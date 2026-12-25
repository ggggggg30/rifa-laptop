# La gran Navidad de Four Lokoz

## Operación

La sección se publica en `/sorteo.html` en el mismo sitio y utiliza la autenticación existente. No crea otro tablero, no consulta pagos y no cambia la distribución original.

El acceso de administración se concede únicamente a la identidad cuyo correo verificado coincide con la configuración privada del servidor, y exige una sesión vigente de Supabase. La interfaz no compara correos para conceder permisos. El organizador debe tener una cuenta existente antes de iniciar sesión; configurar un correo autorizado no crea automáticamente esa cuenta.

1. Iniciar sesión con la cuenta autorizada y abrir «Gran sorteo navideño».
2. Revisar la lista provisional, sonido, volumen y movimiento. Abrir la página no cierra las inscripciones.
3. Solo cuando se decida terminar las ventas: pulsar «INICIAR Y CERRAR INSCRIPCIONES» y confirmar. Se necesitan al menos 23 raspados. El cierre es irreversible desde la aplicación.
4. Abrir las puertas 01 a 23 en orden, raspar o usar «Descubrir sin raspar», y jalar la palanca o pulsar el botón de giro.
5. La puerta 24 sortea únicamente entre los 23 finalistas. La celebración conserva el ganador hasta salir. Recargar recupera los resultados, no vuelve a sortear.

## Garantías del servidor

- El cierre y los raspados originales comparten el mismo bloqueo transaccional de PostgreSQL. Un raspado confirmado antes del cierre participa; uno posterior no puede confirmar su escritura.
- Se congela `amount` de cada ticket `revealed`, sin filtro de pago. Se excluyen disponibles y reservados sin raspar.
- Cada resultado se guarda antes de que el navegador reproduzca la animación. El número de paso, la solicitud idempotente y las restricciones de unicidad evitan giros duplicados.
- Se usa `pgcrypto.gen_random_bytes(4)` con muestreo por rechazo de uint32; se descarta el excedente antes del módulo para evitar sesgo. La elección final es uniforme entre los 23 finalistas. Para N participantes, P(ganar)=(23/N)*(1/23)=1/N.
- Tablas privadas con RLS y sin escrituras directas de vendedores. Funciones públicas invoker y lógica privilegiada en un esquema no expuesto.
- Lista y resultados inmutables para los usuarios de la aplicación. Registro de usuario, fecha, hora, hash del conjunto y cadena de hashes. Esto no pretende impedir que el propietario administrador de la base modifique su propia infraestructura.
- Realtime solo publica una señal mínima sin números ocultos ni datos personales. La sección autorizada recupera el estado por RPC, con consulta periódica como respaldo.

## Presentación

24 puertas metálicas, raspado horizontal, partículas, ruleta circular numerada, palanca roja, celebración de finalistas y final con laptop, confeti y fuegos artificiales. Audio sintetizado original con Web Audio; no se utilizan grabaciones de terceros. Volumen, silencio y reducción de movimiento. El audio requiere interacción del usuario; háptica y pantalla completa dependen del navegador. El modo transmisión oculta la administración.

La animación no elige números. La matemática del ángulo se verifica para todos los índices de conjuntos de 1 a 200 participantes.

## Recuperación

- Punto previo de código: `c575bce834290bfa0dfea6a794e7686340f283cf`.
- Rama de recuperación: `recovery/pre-four-lokoz-navidad-20261224`.
- La base conserva un registro privado de recuperación con el tablero al iniciar esta implementación y la definición anterior de `get_board`.
- No restaurar ese tablero sobre nuevas ventas. Las ventas siguieron funcionando durante la implementación y el progreso posterior es legítimo.
- No revertir las protecciones del servidor después de cerrar el evento: un rollback de frontend no debe reabrir ventas ni borrar resultados.
- Las migraciones aplicadas se conservan en el historial del proyecto Supabase. Ninguna migración de instalación cierra o gira el evento oficial.

## Pruebas y alcance

### Base de datos

25 comprobaciones sobre copias aisladas de las tablas y funciones, con identidades sintéticas y rollback: permisos, sesión, mínimo 23, exclusión de reservados, lista congelada, cierre, bloqueo de escrituras, secuencia, idempotencia, 23 finalistas únicos, final entre finalistas, rechazo de cambios al ganador y cadena de hashes. Para simular todo el ciclo rápidamente se redujo a cero la espera solamente en la copia de pruebas después de verificar la restricción de espera.

Dos transacciones PostgreSQL independientes en el entorno sintético intentaron la misma selección simultáneamente: recibieron el mismo resultado persistido y quedó una sola fila. La evidencia se conserva en la tabla privada de informes; el esquema y los trabajos temporales se eliminaron.

### Interfaz y matemáticas

`tests/xmas-core.test.mjs`: 60,300 comprobaciones del ángulo de parada, conjuntos restantes, final válida y rechazo de duplicados.

`tests/xmas_ui.py`: 26 verificaciones con los módulos reales de interfaz, backend HTTP sintético aislado y Chromium en tamaños de escritorio y celular. Incluye el ciclo completo de 23 finalistas más final, dos contextos de navegador, raspado, arrastre de palanca, pérdida de respuesta después de guardar, desconexión, recarga, controles accesibles y presentación sin correos. Se bloquean peticiones a servicios externos durante esa prueba.

Ejecución aprobada: https://github.com/ggggggg30/rifa-laptop/actions/runs/51730689450

Estas pruebas no son una prueba en celulares físicos ni una transmisión real en Facebook/TikTok. No prueban un inicio de sesión del organizador real si esa cuenta no existe. No se cerraron inscripciones ni se hicieron selecciones del evento oficial.

### Publicación

El workflow utiliza un ejecutor estándar de GitHub para un repositorio público, con acceso de lectura y sin secretos de producción. `tests/public_smoke.py` realiza únicamente lecturas del sitio desplegado y carga sin sesión. No inicia sorteos, crea usuarios ni llama a operaciones de escritura.
