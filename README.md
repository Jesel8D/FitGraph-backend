# FitGraph backend — etapa 2B

API REST académica local con Node.js 24, Express, `pg`, `mongodb` y `neo4j-driver`. Las pruebas ejecutadas usan exclusivamente `fitgraph3-local`; el frontend local fue verificado mediante un recorrido real en [2C.1](../FitGraph-context/docs/15_RESULTADOS_FRONTEND_2C1.md). Documentos compartidos: [contratos](../FitGraph-context/docs/05_CONTRATOS_API.md), [consistencia](../FitGraph-context/docs/04_PROPIEDAD_Y_CONSISTENCIA.md) y [resultados 2B](../FitGraph-context/docs/14_RESULTADOS_BACKEND_2B.md).

## Iniciar en Windows / PowerShell

1. Comprueba Docker Desktop y los servicios del Compose ya existente: desde `../FitGraph-database`, `docker compose --project-name fitgraph3-local --env-file .env -f compose.integrado.yaml ps`. **No reinicializar bases ni cargar semillas sobre datos existentes.**
2. En `FitGraph-backend`, ejecuta `npm.cmd ci`. El sufijo `.cmd` evita la restricción de scripts `npm.ps1` observada en PowerShell.
3. Si no existe, copia `.env.example` a `.env`: `if (!(Test-Path .env)) { Copy-Item .env.example .env }`. Edita localmente `PGUSER`, `PGPASSWORD`, `MONGO_USER`, `MONGO_PASSWORD` y `NEO4J_PASSWORD` para que coincidan con el `.env` privado de database. No compartas ni registres credenciales. Ya existe un `.env` local en esta máquina; no sobrescribirlo.
4. `npm.cmd start`. La API escucha en `127.0.0.1:3000` por defecto. `Invoke-RestMethod http://127.0.0.1:3000/health` comprueba los tres motores. Detener con Ctrl+C; el backend no elimina volúmenes ni datos.

Se emplean `MAX_RETRIES=3` y `RETRY_INTERVAL_MS=10000` por defecto. El arranque busca operaciones pendientes y el proceso repite la búsqueda a intervalos. No se procesan automáticamente operaciones en estado `error`. El sistema carece de autenticación y autorización y está limitado a demostración local con datos ficticios; no usarlo como servicio expuesto ni con datos reales. El payload durable almacena temporalmente detalles en SQL; cifrado, control de acceso y retención para uso real están pendientes.

La API no configura CORS. El frontend Vite usa un proxy de desarrollo hacia `127.0.0.1:3000` y rutas relativas; cualquier política CORS de despliegue queda pendiente de definición y prueba.

## Ejemplo de creación ficticia

Con el grafo y la semilla de 2A.5 cargados, desde PowerShell:

```powershell
$cabeceras = @{ 'Idempotency-Key' = [guid]::NewGuid().ToString() }
$cuerpo = @{
  usuario_id = '11111111-1111-4111-8111-111111111111'
  sesion_planificada_grafo_id = 'S001'
  realizada_en = '2026-11-18T12:00:00Z'
  bitacora = @{
    observaciones = 'Ejemplo ficticio de API'
    ejercicios = @(@{ id_ejercicio_grafo = 'EX-01'; series = @(@{ numero = 1; repeticiones = 10; carga_kg = 20.5; rir = 2 }) })
  }
} | ConvertTo-Json -Depth 8
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:3000/sesiones-realizadas' -Headers $cabeceras -ContentType 'application/json' -Body $cuerpo
```

La creación añade datos de demostración que permanecen en el entorno. Conserva la clave para reintentar la misma solicitud; reutilizarla con otro contenido produce 409. Si la respuesta es 503 con `operacion_id`, consultar `/operaciones/{id}`; no crear otra sesión con otra clave por un resultado incierto.

## Pruebas

`npm.cmd test` ejecuta unitarias sin modificar bases. `npm.cmd run test:integration` requiere `.env`, Docker y los tres contenedores exactos `fitgraph3-local`, verifica los nombres, puertos y proyecto antes de escribir, crea registros ficticios identificables que **no elimina** y detiene temporalmente solo el contenedor MongoDB aislado antes de restaurarlo. No ejecutarlo mientras otra persona dependa de ese MongoDB. Si el proceso de pruebas se interrumpe abruptamente, revisar y arrancar de nuevo ese contenedor. Las pruebas no ejercen borrado físico.

## Componentes

`src/config.js`/`db.js` configuran conexiones; `repositories/` encapsula cada motor; `services/` coordina sesiones, idempotencia y recuperación; `validators.js`, `controllers/` y `app.js` implementan validación y HTTP; `server.js` inicia el servicio y el recuperador. `tests/unit` y `tests/integration` cubren errores y el flujo integrado. La auditoría histórica y los archivos existentes de database no se modificaron en esta etapa.
