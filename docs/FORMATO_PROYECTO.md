# Formato de proyecto de Tijo (`.tijo.json`)

Es el archivo que genera **Exportar proyecto** y que lee **Importar proyecto**. Sirve para pasar un proyecto a otro navegador o hacer una copia de seguridad. Es JSON (UTF-8) y está validado con `zod` en `app/src/core/project-file.ts`.

**Versión del formato:** `1` (`schemaVersion` del archivo). Un archivo de una versión **más nueva** que la app se rechaza con un mensaje claro; uno más viejo se migrará (hoy solo existe la 1).

## Qué lleva y qué NO lleva

| Lleva | NO lleva (a propósito) |
|---|---|
| Nombre, fechas, etapa y ajustes del proyecto | El video o el audio |
| Datos del archivo de origen: nombre, tamaño, duración, resolución, fps | La ruta del archivo en tu equipo, ni la clave del archivo enlazado (`handleKey`) |
| La transcripción (texto original pegado y/o interpretada con tiempos por palabra) | Claves de API ni ningún ajuste de la persona |
| Las ideas, con su puntaje, razones, estado y ediciones de clip | Identificadores de proyecto ajenos: al importar se crean **identificadores nuevos** |

Al importar, el proyecto queda **sin archivo de video enlazado**: hay que volver a elegir el video cuando se necesite. Importar dos veces el mismo archivo crea dos proyectos distintos.

## Estructura

```jsonc
{
  "format": "tijo-project",          // siempre este valor
  "schemaVersion": 1,                // versión del formato del archivo
  "exportedAt": "2026-12-20T12:00:00.000Z",   // ISO 8601
  "appVersion": "0.1.0",             // opcional: versión de Tijo que lo exportó
  "project": {
    "id": "…", "name": "Podcast ep 42",       // id: se reemplaza al importar
    "createdAt": "2026-12-20T09:00:00.000Z",
    "updatedAt": "2026-12-20T09:30:00.000Z",
    "schemaVersion": 1,              // versión del esquema de Project (para migraciones)
    "stage": "created",              // created | audio | transcribed | ideated | done
    "source": {
      "kind": "video",               // video | audio | transcript
      "fileName": "podcast_ep42.mp4",
      "size": 1500000,               // bytes
      "duration": 4324,              // segundos (0 si es solo una transcripción)
      "width": 1920, "height": 1080, // opcionales
      "fps": 30                      // opcional: se mide al procesar el video
    },
    "settings": {
      "language": "auto",            // "auto" o un código ("es", "en"…)
      "minLen": 20, "maxLen": 60,    // duración de los Shorts, en segundos
      "style": "auto",               // auto | didactic | fun | opinion | stories
      "mode": "heuristic",           // heuristic (sin IA) | ai
      "engine": "local-base",        // local-tiny | local-base | groq | openai
      "ideaCount": "auto"            // "auto" o un número entre 1 y 200
    },
    "exportSettings": { /* opcional: ver "Exportación" */ }
  },
  "transcript": {                    // o null si el proyecto aún no tiene
    "raw": { "text": "…", "format": "srt", "fileName": "charla.srt" },   // opcional
    "parsed": {                      // opcional: la transcripción interpretada, con tiempos
      "language": "es", "duration": 4324, "provider": "import-srt", "createdAt": "…",   // "import-srt", "import-vtt" o "local-whisper-tiny" / "local-whisper-base"
      "wordTimings": "estimated",    // opcional: "exact" (los dio el motor) o "estimated" (ver abajo). Ausente = exact
      "segments": [
        { "id": "s1", "start": 0, "end": 3, "text": "Hola a todos.", "speaker": "…",
          "words": [ { "text": "Hola", "start": 0, "end": 0.5, "confidence": 0.99 } ] }
      ]
    }
  },
  "ideas": [
    {
      "id": "…", "start": 725, "end": 768, "title": "…", "hook": "…",
      "why": ["@hook.question", "@number.concrete"], "tags": ["@question", "@number"],   // ver "Razones y etiquetas"
      "score": 92, "scoreBreakdown": { "hook": 0.8 },      // scoreBreakdown opcional
      "status": "new",               // new | favorite (heredado, ver abajo) | selected | discarded
      "favorite": true,              // opcional: marca de favorita, independiente del estado
      "origin": "heuristic",         // heuristic | ai | manual
      "suggestedTitle": "…",         // opcional: el título que propuso la IA, para saber si se cambió
      "edits": { /* opcional: ver "Ediciones de clip" */ },
      "exportOrder": 0               // opcional: lugar en la cola de exportación (ver "Exportación")
    }
  ]
}
```

Todos los tiempos están en **segundos**. Las ideas no llevan `projectId` en el archivo (se asigna al importar).

### Tiempos de palabra estimados (`wordTimings`)

Una transcripción importada de un SRT o VTT solo trae tiempos por subtítulo (cue), no por palabra. Tijo reparte la duración de cada cue entre sus palabras según su largo y marca la transcripción con `"wordTimings": "estimated"`. Sirve para ubicar ideas y mostrar el texto, pero un corte a mitad de cue puede errar por décimas de segundo. Las transcripciones de Whisper (Fase 4) traen tiempos reales y no llevan la marca.

### Transcripciones hechas por Whisper local

Una transcripción que Tijo hizo con Whisper **no tiene `raw`** (no hay un texto original que conservar), su `provider` es `local-whisper-tiny` o `local-whisper-base`, y sus tiempos por palabra son **exactos** (`wordTimings` ausente). Los tiempos ya llevan la corrección de retraso del modelo (ver `DECISIONS.md`, Fase 4).

### Lo que el archivo NO lleva de la Fase 4

El **audio extraído** (16 kHz en bloques de 5 min, ~115 MB por hora), la **curva de energía** y los **bloques transcritos a medias** son datos de trabajo de este navegador (IndexedDB): no se exportan. Al importar el proyecto en otro navegador hay que volver a elegir el video, y como no hay curva de energía el criterio de energía del puntaje no suma ni resta hasta que se vuelva a procesar el video. Lo que sí va es la transcripción terminada y las ideas.

### Razones y etiquetas (`why` y `tags`)

Las ideas del modo sin IA guardan **códigos** con prefijo `@` (por ejemplo `@hook.claim`, `@closing.conclusion`, `@number.concrete`; etiquetas como `@question`, `@claim`, `@number`, `@conclusion`, `@list`) y la interfaz los traduce al idioma de quien los ve. La lista vive en `app/src/core/reasons.ts`. Un texto **sin** `@` (por ejemplo, el que escriba un modelo de IA en la Fase 7) se muestra tal cual. Un código desconocido se muestra sin el `@`.

### Favoritas y estado

`favorite` es una marca aparte del `status`: una idea puede ser favorita **y** estar en la cola de exportación (`status: "selected"`). El estado `"favorite"` viene de la primera versión del formato; se sigue leyendo como favorita pero ya no se escribe. Una idea cuenta como "tocada" (y no se reemplaza al cambiar la sensibilidad) si es favorita, está elegida o descartada, tiene `edits`, o su `title` ya no coincide con el que sale de su `hook`.

### Ediciones de clip (`edits`)

Lo que la persona ajustó en el editor. Si falta, el clip es el que propuso Tijo con los valores de partida. `start` y `end` de la **idea** nunca cambian al editar: son la propuesta original. **Cualquier exportador debe leer el tramo con `clipRange(idea)`** (`app/src/core/clip.ts`), no con `idea.start/end`.

```jsonc
"edits": {
  "start": 726.1, "end": 761.4,      // segundos del video original; end > start
  "crop": {
    "mode": "manual",                // center | manual | contain (todo el video, con fondo desenfocado)
    "x": 0.31,                       // CENTRO del encuadre, de 0 a 1 del ancho del video. Solo cuenta con "manual"
    "ratio": "9:16"                  // 9:16 (1080×1920) | 1:1 (1080×1080) | 4:5 (1080×1350)
  },
  "captions": {
    "style": "highlight",            // clean | highlight (la palabra que suena) | karaoke
    "fontSize": 72,                  // píxeles sobre una salida de 1080 de ancho
    "position": 0.75,                // 0 = arriba, 1 = abajo, del recorrido vertical disponible
    "lines": 2,                      // líneas en pantalla como máximo (1 a 3)
    "textOverrides": { "12": "corregida", "13": "" }   // opcional
  },
  "hookText": "Mira esto"            // opcional: texto grande los primeros 3 s. Ausente = sin gancho
}
```

- `textOverrides`: la clave es el **índice de la palabra en toda la transcripción** (empezando en 0) y el valor, el texto que la reemplaza: puede tener varias palabras, y `""` significa que no se muestra. Los tiempos no cambian. Al ir por palabra, la corrección sigue en su sitio aunque se mueva el recorte o cambie el agrupado.
- En vertical el encuadre siempre va centrado; `crop.x` es el centro, así que al cambiar de formato se sigue viendo lo mismo.
- Los valores fuera de rango de un archivo importado se ajustan al abrir el editor.

### Exportación (Fase 6): `exportOrder` y `exportSettings`

Los dos son opcionales; un archivo sin ellos sigue siendo válido y no cambió `schemaVersion`.

```jsonc
// en una idea:
"exportOrder": 0,                    // lugar en la cola de exportación (0 = primero). Solo cuenta si status = "selected"
// en el proyecto:
"exportSettings": {
  "fps": 29.97,                      // opcional: 23.976 | 24 | 25 | 29.97 | 30 | 50 | 59.94 | 60. Ausente = la detectada
  "width": 1080,                     // 1080 | 720 (ancho de la salida vertical)
  "template": "{proyecto}_{n}_{titulo}",   // nombres de archivo
  "sequenceMode": "single",          // single (todos los clips en una secuencia 9:16) | perClip
  "handles": 0,                      // segundos extra a cada lado (0 a 10)
  "formats": ["fcp7xml", "edl", "srt", "json", "csv"],  // fcp7xml | edl | srt | vtt | json | csv
  "render": {                        // opcional (Fase 8): clips MP4. Ausente = preciso y con subtítulos
    "mode": "precise",               // precise (recodifica) | fast (copia el tramo tal cual)
    "captions": true                 // grabar los subtítulos en la imagen (solo en "precise")
  }
}
```

Las ideas elegidas sin `exportOrder` van al final de la cola, por orden de inicio. El orden se guarda en las ideas, y no como lista de ids en el proyecto, porque al importar las ideas reciben ids nuevos.

## Lista de clips (`.csv`)

La pantalla de exportación genera también un `.csv` para planillas. Codificación UTF-8 **con BOM**, separador **`;`**, fin de línea CRLF, una fila de encabezados en el idioma de la interfaz y una fila por clip, en el orden de la cola:

| Columna | Contenido |
|---|---|
| n | Número en la cola (1, 2, 3…) |
| título | Título de la idea |
| inicio, fin | Tramo del clip (con el recorte del editor, sin handles), `HH:MM:SS.mmm` |
| duración | `fin − inicio`, `HH:MM:SS.mmm` |
| puntaje | 0–100, entero |
| archivo | Nombre base de sus archivos (subtítulos, secuencia por clip) |
| gancho | El gancho de la idea |

Las celdas con `;`, comillas o saltos de línea van entre comillas (`""` para una comilla). Una celda que empieza por `=`, `+`, `-`, `@`, tabulador o retorno lleva un apóstrofo delante para que la planilla no la tome como fórmula.

## Reglas de validación

- Se ignoran los campos desconocidos (no se guardan): un archivo con campos de más no mete datos ajenos.
- Límites razonables para evitar archivos absurdos: nombre ≤ 200 caracteres, hasta 5.000 ideas, hasta 50.000 segmentos, texto original ≤ 5 MB; la app rechaza archivos de más de 50 MB.
- Un `score` fuera de 0–100, un tiempo negativo o un estado desconocido hacen que el archivo se rechace, y el mensaje dice qué campo falló.

## Versionado y migraciones

- **`schemaVersion` del archivo:** forma de este JSON.
- **`project.schemaVersion`:** forma del objeto `Project` guardado en IndexedDB. Si cambia, se sube `PROJECT_SCHEMA_VERSION` en `src/core/types.ts` y se escribe una migración.
- **`DB_VERSION`** (en `src/storage/db.ts`): estructura de IndexedDB (almacenes e índices). Cada versión nueva añade un bloque `if (oldVersion < N)` en `upgrade`.
