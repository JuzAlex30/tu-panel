# Tu Panel · guía de instalación (fase 1)

Tiempo aproximado: 25 minutos. Todo lo secreto lo escribes tú directamente en Supabase; nada de eso pasa por el chat ni va a GitHub.

## 1. Supabase (tu proyecto personal `kfivafvqekvihzzhogsi`)

1. **Base de datos.** Supabase > *SQL Editor* > *New query* > pega el contenido de `setup.sql` > *Run*. Debe decir "Success".
2. **Tu usuario.** *Authentication > Users > Add user > Create new user*: tu correo, una contraseña larga y **marca "Auto Confirm User"**.
3. **Cierra el registro.** *Authentication > Sign In / Providers* (o *Settings*): desactiva **"Allow new users to sign up"**. Así solo existe tu cuenta.
4. **Clave pública.** *Project Settings > API Keys*: copia la clave **anon / publishable** (la pública, NUNCA la `service_role`). Ábrela en `config.js` y sustituye `PEGA_AQUI_LA_CLAVE_ANON_PUBLICA`. Esa clave está pensada para ir en la web; la protegen el login y las reglas de la base de datos.
5. **Puente de Tasks.** *Edge Functions > panel-bridge > Code*: sustituye el código por el de `puente/panel-bridge.ts` > *Deploy*. Deja **Verify JWT desactivado** (el propio código comprueba tu sesión).
6. **Un secreto nuevo.** *Edge Functions > Secrets*: añade `ALLOWED_EMAIL` = tu correo exacto. Los demás secretos (Google, BRIDGE_TOKEN) ya están.

## 2. GitHub

1. Crea un repositorio nuevo en TU cuenta personal (por ejemplo `tu-panel`).
2. Sube **todo el contenido de la carpeta** `tupanel-app` (menos `GUIA.md` y `setup.sql`, que son solo para ti; no pasa nada si los subes). *Add file > Upload files* sirve.
3. *Settings > Pages > Build and deployment*: Source **Deploy from a branch**, rama `main`, carpeta `/ (root)` > Save.
4. En un par de minutos tendrás `https://TU-USUARIO.github.io/tu-panel/`.

Ojo: en cuentas gratuitas Pages exige repositorio **público**. Se verá el código del panel (no tus datos: esos están en Supabase detrás del login; y ya he quitado de él tus datos personales).

## 3. Instalarla en el Pixel

1. Abre esa dirección en **Chrome**, entra con tu correo y contraseña.
2. Menú ⋮ > **Instalar aplicación** (o *Añadir a la pantalla de inicio*). Saldrá con el icono de Chispa y el nombre **Tu Panel**, y abrirá a pantalla completa, sin Claude.
3. Dentro de la app: engranaje (arriba a la derecha) > **Importar copia** > elige `tu-panel-datos-iniciales.json` (te lo paso aparte; contiene tus hábitos, tareas, libros, proyectos y metas actuales).

## Qué hay en la fase 1

- Hábitos, tareas, proyectos, metas, libros, laboratorio, energía, racha, efectos y sonidos: igual que en el artifact.
- Tus datos viven en tu Supabase y se copian en el móvil: abre al instante y **funciona sin conexión** (los cambios se envían al volver la red).
- Google Tasks sincronizado mediante el puente.
- Engranaje: exportar copia, importar copia, actualizar, cerrar sesión.

## Qué llega después

- **Fase 2:** agenda (Google Calendar) y Hevy.
- **Fase 3:** asistente con tu clave de Anthropic (guardada solo en el servidor), resumen de la mañana y avisos de racha en el móvil.

## Seguridad: pendiente de tu lado

- Cambia la contraseña de la cuenta de tu organización en Supabase.
- Crea un único *client secret* nuevo de Google y pégalo tú en los secretos de Supabase; borra los antiguos.
- Si quieres, cambia también `BRIDGE_TOKEN` (solo lo usa Claude para el puente).

## Actualizar la app en el futuro

Sustituye los archivos en GitHub (yo te doy los nuevos). Si abres la app y no ves el cambio, ciérrala del todo y ábrela otra vez: la primera apertura enseña la versión guardada y descarga la nueva en segundo plano.
