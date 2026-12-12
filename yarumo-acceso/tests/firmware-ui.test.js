// Contratos del firmware: estas pruebas NO reemplazan compilar en Arduino ni probar el hardware.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const folder = path.resolve(__dirname, "../firmware/yarumo_lector_s3");
const firmware = fs.readFileSync(path.join(folder,"yarumo_lector_s3.ino"),"utf8");
const ui = fs.readFileSync(path.join(folder,"yarumo_ui.h"),"utf8");
const rtc = fs.readFileSync(path.join(folder,"yarumo_rtc.h"),"utf8");
const example = fs.readFileSync(path.join(folder,"config.example.h"),"utf8");

test("pantalla horizontal, tactil y pantalla de bienvenida Yarumo", () => {
  assert.match(firmware, /LCD_ROTATION\s*=\s*1/);
  assert.match(firmware, /YarumoDisplay::mirrorHorizontal\(bus,true\)/);
  assert.match(firmware, /new Arduino_ST7789\([^\n]+LCD_RST,\s*LCD_ROTATION,/);
  assert.match(ui, /static void welcome\(\)/);
  assert.match(ui, /static void idle\(/);
  assert.match(ui, /static void offline\(/);
  assert.match(ui, /static bool readTouch\(/);
  assert.match(ui, /x=319-rawY;\s*y=rawX;/);
  assert.match(ui, /BOOT_BUTTON/);
  assert.match(ui, /CONFIGURAR WIFI/);
});

test("provisionamiento Wi-Fi local protegido y clave NVS", () => {
  assert.match(ui, /WiFi\.softAP\(apSSID\.c_str\(\),apPassword\.c_str\(\)\)/);
  assert.match(ui, /portal\.on\("\/save",HTTP_POST/);
  assert.match(ui, /fromPortalNetwork\(\)/);
  assert.match(ui, /prefs\.putString\("ssid",nextSSID\)/);
  assert.match(ui, /prefs\.putString\("pwd",nextPassword\)/);
  assert.match(ui, /PORTAL_TIMEOUT_MS = 600000/);
});

test("logo original comprimido descomprime a 64x64 sin excedentes", () => {
  const encoded = ui.match(/static const char \*logoRLE = "([0-9A-F]+)"/);
  assert.ok(encoded, "Falta logotipo de Yarumo");
  assert.equal(encoded[1].length % 2, 0);
  let pixels = 0;
  for (let n=0; n<encoded[1].length; n+=2) {
    const packed = parseInt(encoded[1].slice(n,n+2),16);
    assert.ok((packed & 3) < 3, "Color fuera de paleta");
    pixels += packed >> 2;
  }
  assert.equal(pixels, 4096);
});

test("hora NTP America/Bogota, RTC DS3231 opcional e invalidacion OSF", () => {
  assert.match(ui, /configTzTime\("COT5"/);
  assert.match(ui, /YarumoRTC::restore\(\)/);
  assert.match(ui, /YarumoRTC::saveFromSystemClock\(\)/);
  assert.match(ui, /sntp_set_time_sync_notification_cb/);
  assert.match(rtc, /status\s*&\s*0x80/);
  assert.match(rtc, /settimeofday/);
  assert.match(ui, /--:--:--/);
});

test("no sacrificar registros sin hora y no reformatear automaticamente", () => {
  assert.match(firmware, /if\(!clockReady\(\)\)\{/);
  assert.match(firmware, /LittleFS\.begin\(false\)/);
  assert.match(firmware, /#if YARUMO_ALLOW_INITIAL_FS_FORMAT/);
  assert.match(example, /#define YARUMO_ALLOW_INITIAL_FS_FORMAT 0/);
  assert.doesNotMatch(firmware, /LittleFS\.begin\(true\)/);
  assert.match(firmware, /d\["occurredAt"\]=utcNow\(\)/);
});

test("aislamiento de Yarumo, huellas locales y TLS verificado", () => {
  assert.match(firmware, /finger\.fingerFastSearch\(\)/);
  assert.match(firmware, /finger\.storeModel\(slot\)/);
  assert.match(firmware, /client\.setCACert\(ROOT_CA_PEM\)/);
  assert.doesNotMatch(firmware, /setInsecure|control-acceso-nusefa\.onrender\.com/);
  assert.match(example, /yarumo-acceso-92u0\.onrender\.com/);
});

test("estado Wi-Fi separado del servidor y validacion antes de informar exito", () => {
  assert.match(ui, /static void setBackendStatus\(int status\)/);
  assert.match(ui, /API: CONECTADA/);
  assert.match(ui, /API: NO AUTORIZADA/);
  assert.match(ui, /API: NO DISPONIBLE/);
  assert.match(ui, /API: SIN TOKEN O CA/);
  assert.match(firmware, /YarumoUI::setBackendStatus\(code\)/);
  assert.match(firmware, /HUELLA LEIDA/);
  assert.match(firmware, /Pendiente de confirmacion/);
  assert.doesNotMatch(firmware, /HUELLA VALIDADA/);
  assert.match(firmware, /REGISTRO OK/);
});

test("diagnostico independiente no guarda huellas ni modifica flash", () => {
  const diagnostic = fs.readFileSync(
    path.resolve(folder,"../diagnostico_waveshare_s3/diagnostico_waveshare_s3.ino"),"utf8");
  assert.match(diagnostic, /new Arduino_ST7789\([^\n]+LCD_RST,1,/);
  assert.match(diagnostic, /writeC8D8\(0x36, mirrorX \? 0xE0 : 0x60\)/);
  assert.doesNotMatch(diagnostic, /setRotation\(/);
  assert.match(diagnostic, /finger\.verifyPassword\(\)/);
  assert.match(diagnostic, /TOUCH_ADDR/);
  assert.match(diagnostic, /RTC_ADDR/);
  assert.match(diagnostic, /attachInterrupt/);
  assert.doesNotMatch(diagnostic,/finger\.storeModel|LittleFS\.|http\.POST\(/);
});

test("reflejo horizontal MADCTL mantiene la orientacion base 1 y el tactil X", () => {
  assert.match(ui, /giro base 1 y espejo X por MADCTL/);
  assert.match(ui, /x=319-rawY; y=rawX;/);
  assert.match(firmware, /LCD_ROTATION = 1/);
  const display = fs.readFileSync(path.join(folder, "yarumo_display.h"), "utf8");
  assert.match(display, /LANDSCAPE_NORMAL = 0x60/);
  assert.match(display, /LANDSCAPE_MIRRORED_X = 0xE0/);
  assert.match(display, /YARUMO_MADCTL_CMD = 0x36/);
  assert.doesNotMatch(display, /(?:constexpr|const)\s+uint8_t\s+ST7789_MADCTL\s*=/);
  assert.match(diagnosticFile(), /mirrorX=!mirrorX/);
  function diagnosticFile() {
    return fs.readFileSync(path.resolve(folder,
      "../diagnostico_waveshare_s3/diagnostico_waveshare_s3.ino"),"utf8");
  }
});
