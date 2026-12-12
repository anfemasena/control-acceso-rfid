#pragma once
// Reflejo HORIZONTAL real del ST7789, sin girar la pantalla.
// Mantiene la geometria 320x172 y la rotacion base 1 de Arduino_GFX.
// MADCTL 0x36: en orientacion horizontal (MV=1), MY controla la
// inversion izquierda/derecha respecto a la rotacion 1.
// Arduino_GFX ST7789: r=1 -> MX|MV=0x60; espejo X -> MX|MY|MV=0xE0.
// Aplicar DESPUES de gfx->begin(); y de cualquier setRotation(1).
#include <Arduino_GFX_Library.h>

namespace YarumoDisplay {
static constexpr uint8_t YARUMO_MADCTL_CMD = 0x36;
static constexpr uint8_t LANDSCAPE_NORMAL = 0x60;
static constexpr uint8_t LANDSCAPE_MIRRORED_X = 0xE0;
static inline void mirrorHorizontal(Arduino_DataBus *displayBus, bool enabled=true) {
  if (!displayBus) return;
  displayBus->beginWrite();
  displayBus->writeC8D8(YARUMO_MADCTL_CMD,
                         enabled ? LANDSCAPE_MIRRORED_X : LANDSCAPE_NORMAL);
  displayBus->endWrite();
}
} // namespace YarumoDisplay
