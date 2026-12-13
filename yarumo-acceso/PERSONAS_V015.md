# Yarumo v0.15.0 — Base universal de personas
Backend API 0.5.0; firmware estable ONE 0.14.1 sin cambios.
## Uso
1. Iniciar sesión como titular. Abrir Campos, Nuevo campo; elegir tipo, opciones, orden, obligatoriedad, unicidad, visibilidad y valor inicial.
2. Abrir Personas, Nueva persona; los campos activos forman el formulario. Guardar, buscar por nombre, código o valor personalizado, filtrar estado, ordenar y editar.
3. Para archivar un campo desmarcar Campo activo. No elimina valores; puede reactivarse. Las etiquetas pueden cambiar sin alterar su UUID. La visibilidad solo controla la columna, no es un permiso de acceso.
## Alcance
Tipos: texto, texto largo, entero, decimal, fecha, booleano, selección única/múltiple, correo, teléfono. Límite inicial 60 campos por organización (incluidos archivados), 50 registros por página en interfaz, 100 máximo API, 64 KiB JSONB por registro. Unicidad por igualdad de valor JSONB tipado, correo normalizado a minúsculas; no disponible para booleanos, selección múltiple y texto largo. No se cambia el tipo de un campo existente. Para activar obligatoriedad con personas existentes, completar primero todos sus valores. Los predeterminados se aplican a nuevas personas, no retroactivamente.
## API
GET/POST /api/person-fields; PATCH /api/person-fields/:id con revision. GET /api/person-records?q=&page=&limit=&sort=&active=; POST /api/person-records; PATCH /api/person-records/:id con data_revision. Identidades y datos personalizados permanecen en ya_people.custom_data (JSONB con UUID de campo como clave). La tabla ya_person_fields contiene definiciones. El titular accede a la nueva API; administradores no titulares mantienen acceso básico legado (sin valores personalizados). Creación antigua respeta campos requeridos y predeterminados; la edición de estado antigua se conserva.
## Seguridad
Sesión/CSRF existentes, aislamiento org_id, RLS, validación de tipos y opciones, bloqueo transaccional por organización en escrituras, control optimista de revisiones, auditoría sin valores personales. No exponer credenciales, imágenes ni plantillas biométricas. Los permisos granulares por campo, archivos y conversiones de tipo quedan pendientes. No usar datos sensibles reales hasta establecer políticas de tratamiento.
## Pruebas
Pruebas de validación JS y referencias DOM, prueba SQL revertida con 1000 personas sintéticas de una organización y una de otra, renombrado/archivo sin pérdida de datos, búsqueda de valores, restricción de nombre de campo y formato JSONB. No es una prueba de carga, ni reemplaza el ensayo autenticado en navegador.
## Próximos pasos
0.15.1 importación/exportación masiva, 0.15.2 consultas AND/OR, 0.15.3 actividades simultáneas y sesiones, 0.15.4 horarios y 0.15.5 alertas. No modificar firmware hasta disponer de contratos de API completos.
