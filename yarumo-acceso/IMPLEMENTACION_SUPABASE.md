# Yarumo Acceso — fase modular con Supabase
Fecha: 2026-12-12. Rama de laboratorio independiente. No modificar NUSEFA/Fátima ni main.

## Estado
- Proyecto Supabase independiente creado. Esquema privado `yarumo`; 20 tablas.
- Las tres migraciones registradas en `supabase/migrations/` son las aplicadas en este proyecto; **no repetirlas** en la base ya preparada.
- Tablas protegidas con RLS y sin acceso para anon/authenticated. Rol dedicado `yarumo_backend` con DML, sin DDL ni BYPASSRLS. Permanece NOLOGIN hasta aprovisionar su contraseña.
- Panel Servicios: catálogo de funciones, hardware y capacidad declarada, personas y servicios asignados al terminal. La revisión de configuración se incrementa en cada cambio.
- El flujo anterior de huellas/AS608 conserva su límite de 10 en la API antigua; el nuevo modelo no tiene ese límite. NO se han transferido plantillas ni implementado sincronización física.
- El firmware de referencia continúa siendo v0.12.0.

## Despliegue Render (pendiente)
1. En Supabase, abrir Connect > Session pooler (IPv4, 5432) y comprobar el host exacto asignado a este proyecto.
2. Aprovisionar una contraseña aleatoria exclusiva del rol `yarumo_backend`, activar LOGIN y transferirla directamente a los secretos de Render. No usar la contraseña de una organización o de otro servicio; no publicar la cadena en GitHub.
3. Usar la URL de conexión del pooler, con usuario `yarumo_backend.<project-ref>`. Evitar parámetros SSL en la URL que puedan invalidar las opciones de Node pg; configurar TLS con variables del servicio. Si la cadena de certificados no está en el almacén de confianza del runtime, configurar `YARUMO_DB_CA_CERT` con la CA oficial. No deshabilitar la validación.
4. Variables: `YARUMO_DATABASE_URL` (secreto), `YARUMO_DB_SCHEMA=yarumo`, `YARUMO_DB_SSL=require`. Mantener `YARUMO_REGISTRATION_CODE` (secreto).
5. Incorporar esta rama únicamente a la rama aislada que usa el servicio Yarumo, o seleccionar la rama de laboratorio en su servicio. No desplegar sobre NUSEFA.
6. Verificar el despliegue, GET /api/health (database ready), login, creación de organización, persona, servicio, terminal y asignaciones con datos ficticios. Comprobar permisos entre organizaciones. No utilizar datos de menores durante pruebas.
7. Configurar el nuevo ESP32 con HTTPS validado, token propio y almacenamiento local seguro. No usar claves de Supabase en los dispositivos.

## API modular
Todas las rutas administrativas requieren sesión y las mutaciones CSRF. La configuración del terminal requiere titular.
- GET/POST /api/services
- GET/PATCH /api/devices/:id/config: readerKind, readerCapacity (integer o null), serviceIds, personIds; reemplazo completo de asignaciones activas.
- GET /api/device/config: bearer token; lector, capacidad, revisión, servicios, total de personas.
- GET /api/device/people?after=:uuid: bearer token; exclusivamente personas activas asignadas al propio terminal, paginación de 100.
- GET /api/health: consulta PostgreSQL real, HTTP 503 ante fallo.

## Verificación realizada
- 1.000 personas sintéticas y sus asignaciones, validación de pertenencia a la organización y deduplicación de eventos y refrigerios mediante restricciones SQL. Pruebas en transacción revertida, base de datos vacía al finalizar.
- Verificación de RLS y ausencia de lectura por roles públicos. Backend sin privilegios de crear objetos.
- Análisis de sintaxis de JavaScript; revisión de identificadores DOM. No se ha ejecutado aún el servidor Node con la conexión real, ni verificado la UI en navegador.

## Fases siguientes
- Integración HTTP del ESP32 sin modificar LCD, táctil y teclado.
- Adaptadores de identidad; registro local y posterior sincronización de credenciales; validación experimental de formato y compatibilidad AS608 antes de considerar almacenar plantillas cifradas.
- Protección y minimización de datos, autorización aplicable, mecanismo alternativo no biométrico, retención y borrado. No condicionar los refrigerios a una huella.
- Implementar eventos de servicios, lógica transaccional de beneficios, conciliación offline y reportes, más pruebas con múltiples terminales.
