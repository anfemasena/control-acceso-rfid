# Yarumo v0.17.0 — registro dirigido (candidato)
El titular inicia desde Personas, selecciona lector y modo; ONE recibe una orden HTTPS autenticada, captura dos veces (nueva) o una vez (existente) y guarda sólo el resultado local. El titular confirma identidad físicamente antes de crear la credencial central. No se transmiten imágenes ni plantillas.

## Despliegue
1. Validar la migración 20261213080000_remote_enrollments.sql en staging con el esquema yarumo y el rol yarumo_backend.
2. Ejecutar npm run check y npm test en yarumo-acceso; probar los dos modos, pérdida de red, expiración, cancelación y rechazo de otra organización.
3. Aplicar migración a la base de Yarumo antes de desplegar backend; no tocar el sistema NUSEFA legado.
4. Compilar el firmware v0.17.0 en Arduino IDE y probar con ONE; publicar OTA sólo después de las pruebas.
5. Si el servidor no confirma, no considerar la huella asociada. Si ya se almacenó una plantilla, recuperar mediante modo existente; no borrarla automáticamente.

## Compatibilidad
La API manual de v0.16 continúa. Una orden por lector; caduca a los 5 min. Los datos biométricos permanecen en AS608 y la generación en NVS; sólo se transmite generación para asociar la casilla, cuyo hash almacena el servidor. Confirmación y revocación bajo bloqueo de organización; no se sobrescriben credenciales activas.
Pendiente: inventario remoto, capacidad y borrado físico remoto; revocación lógica existente preservada.
