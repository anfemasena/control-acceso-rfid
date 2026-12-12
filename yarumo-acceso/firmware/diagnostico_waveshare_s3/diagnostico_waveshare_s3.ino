/*
 * Yarumo Acceso - DIAGNOSTICO DE BANCO
 * Waveshare ESP32-S3-Touch-LCD-1.47 + AS608 UART + DS3231 opcional.
 * SIN claves Wi-Fi, SIN API, SIN huellas almacenadas, SIN cambios en LittleFS.
 * Comprueba 320x172 horizontal, tactil, sensor AS608 y RTC.
 */
#include <Arduino.h>
#include <Wire.h>
#include <Arduino_GFX_Library.h>
#include <Adafruit_Fingerprint.h>
#include <HardwareSerial.h>

static constexpr int LCD_CS = 21, LCD_DC = 45, LCD_SCK = 38;
static constexpr int LCD_MOSI = 39, LCD_RST = 40, LCD_BL = 46;
static constexpr int TP_SDA = 42, TP_SCL = 41, TP_RST = 47, TP_IRQ = 48;
static constexpr int FINGER_RX = 1, FINGER_TX = 2;
static constexpr uint8_t TOUCH_ADDR = 0x63;
static constexpr uint8_t RTC_ADDR = 0x68;

Arduino_DataBus *bus = new Arduino_ESP32SPI(LCD_DC,LCD_CS,LCD_SCK,LCD_MOSI);
Arduino_GFX *gfx = new Arduino_ST7789(bus,LCD_RST,1,false,172,320,34,0,34,0);
HardwareSerial fingerUart(1);
Adafruit_Fingerprint finger(&fingerUart);
bool touchDetected = false, rtcDetected = false, fingerDetected = false;
volatile bool touchIRQ = false;
uint32_t lastPrint = 0, lastTouch = 0;
void IRAM_ATTR touchInterrupt() { touchIRQ = true; }

bool i2cExists(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

void redraw(int x = -1,int y = -1) {
  gfx->fillScreen(0x0925);
  gfx->setTextColor(0xFFFF); gfx->setTextSize(2);
  gfx->setCursor(9,8); gfx->print("YARUMO ACCESO");
  gfx->drawFastHLine(8,36,303,0x07E0);
  gfx->setTextSize(1);
  gfx->setCursor(12,49);gfx->print("LCD: 320 x 172 - HORIZONTAL");
  gfx->setCursor(12,65);gfx->print("AXS5106L: ");gfx->print(touchDetected?"DETECTADO":"NO DETECTADO");
  gfx->setCursor(12,81);gfx->print("AS608:    ");gfx->print(fingerDetected?"DETECTADO":"NO DETECTADO");
  gfx->setCursor(12,97);gfx->print("DS3231:   ");gfx->print(rtcDetected?"DETECTADO":"NO INSTALADO");
  gfx->drawFastHLine(9,115,302,0x07E0);
  gfx->setTextColor(0xFEC0);
  gfx->setCursor(12,125);
  gfx->print("Toque la pantalla para ver XY");
  gfx->setCursor(12,143);
  if(x<0){gfx->print("XY: ESPERANDO TOQUE...");}
  else{
    gfx->print("XY: ");gfx->print(x);gfx->print(", ");gfx->print(y);
    // Marcar el punto solamente dentro de la zona inferior, para conservar lecturas.
    Serial.printf("TOUCH raw/mapped: %d,%d\n",x,y);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LCD_BL,OUTPUT);digitalWrite(LCD_BL,HIGH);
  gfx->begin();
  Wire.begin(TP_SDA,TP_SCL);Wire.setClock(400000);
  pinMode(TP_RST,OUTPUT);digitalWrite(TP_RST,LOW);delay(50);digitalWrite(TP_RST,HIGH);delay(250);
  pinMode(TP_IRQ,INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(TP_IRQ),touchInterrupt,FALLING);
  touchDetected=i2cExists(TOUCH_ADDR);
  rtcDetected=i2cExists(RTC_ADDR);
  fingerUart.begin(57600,SERIAL_8N1,FINGER_RX,FINGER_TX);
  finger.begin(57600);
  fingerDetected=finger.verifyPassword();
  Serial.println("YARUMO DIAGNOSTICO: solo lectura; nunca registra huellas");
  Serial.printf("Pantalla: %d x %d\n",gfx->width(),gfx->height());
  Serial.printf("Tactil: %s, AS608: %s, RTC: %s\n",
        touchDetected?"OK":"NO",fingerDetected?"OK":"NO",rtcDetected?"OK":"NO");
  redraw();
}

void loop() {
  if(touchDetected) {
    // El AXS5106L puede entregar una IRQ breve: capturar flanco, no nivel.
    if(touchIRQ && millis()-lastTouch>300) {
      noInterrupts();touchIRQ=false;interrupts();
      lastTouch=millis();
      Wire.beginTransmission(TOUCH_ADDR);Wire.write((uint8_t)0x01);
      if(Wire.endTransmission(false)==0){
        uint8_t data[14]={0};
        if(Wire.requestFrom((uint8_t)TOUCH_ADDR,(uint8_t)14)==14){
          for(uint8_t i=0;i<14;i++)data[i]=Wire.read();
          if(data[1]>0 && data[1]<=2){
            int rawX=((data[2]&15)<<8)|data[3];
            int rawY=((data[4]&15)<<8)|data[5];
            int x=rawY,y=rawX; // Rotacion 90 grados del LCD.
            if(x>=0 && x<320 && y>=0 && y<172)redraw(x,y);
          }
        }
      }
    }
  }
  if(millis()-lastPrint>=10000) {
    lastPrint=millis();
    Serial.printf("ESP32 activo; sensor AS608=%s, RTC=%s\n",
        fingerDetected?"OK":"NO",rtcDetected?"OK":"NO");
  }
  delay(20);
}
