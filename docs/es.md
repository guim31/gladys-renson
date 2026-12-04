# Renson Endura Delta

Gladys lee y controla una ventilación de doble flujo **Renson Endura Delta** en su red local, a través de la
API local de la unidad (la que usa la aplicación Renson en casa), sin la nube de Renson.

> Developed without the hardware: feedback welcome. Desarrollada sin el aparato: sus comentarios son
> bienvenidos. La integración sigue la integración `renson` de Home Assistant y las respuestas reales de su
> biblioteca. Díganos qué funciona y qué no:
> [github.com/guim31/gladys-renson/issues](https://github.com/guim31/gladys-renson/issues).

Sin relación con Renson.

## Qué obtiene

- La calidad del aire: **CO2**, **Calidad del aire (IAQ)** (un equivalente de CO2, en ppm), **Humedad**,
  **Temperatura interior** (el aire extraído de la casa) y **Temperatura exterior**.
- El **Nivel de ventilación** (0 a 4) y el **Modo de ventilación**, controlables desde Gladys y las escenas.
- El filtro: **Vida útil del filtro** (porcentaje) y **Filtro (días restantes)**.
- **Bypass abierto** (el bypass de verano deja entrar aire fresco sin recuperación de calor) y
  **Protección antihielo**.
- Dos disparadores de escena, dos acciones de escena y un widget del panel.

Una unidad sin la opción de sensor CO2 o IAQ (su tipo no los cita) no tiene función para él.

## Requisitos

- Una Renson Endura Delta conectada a su red (Ethernet, o el módulo Wi-Fi de Renson), la que la aplicación
  Renson alcanza en casa.
- Su dirección IP. Dele una dirección fija en su router: la integración la lee en esa dirección.
- Gladys 5.1 o posterior.

## Instalación

1. En Gladys, abra **Integraciones → Instalar desde GitHub** e introduzca
   `https://github.com/guim31/gladys-renson`.
2. Abra la configuración de la integración e introduzca la dirección IP de la unidad.
3. Abra la pestaña **Descubrimiento** y añada la unidad a Gladys.

## Configuración

| Campo                            | Función                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| Dirección IP de la unidad        | Una dirección, o varias separadas por comas (varias unidades).                        |
| Intervalo de actualización       | Frecuencia de lectura de la unidad: 10, 15, 30 (por defecto) o 60 segundos.           |
| Aviso del filtro                 | Cuándo se activa «Filtro por cambiar»: al final, o 7, 14 o 30 días antes.             |
| Umbral de CO2                    | El nivel del disparador «CO2 demasiado alto»: 800 a 1500 ppm (1200 por defecto).      |
| Idioma de los nombres y mensajes | Los nombres de las funciones (fijados al añadir el aparato) y los mensajes de escena. |

El botón **Comprobar las unidades** lee todas las direcciones e indica qué unidades responden.

## Nivel y modos de ventilación

El **Nivel de ventilación** va de 0 a 4: 1 a 4 son los cuatro niveles de la unidad, 0 es el nivel de
vacaciones (el mínimo). Elegir un nivel pone la unidad en modo manual en ese nivel.

El **Modo de ventilación** tiene cuatro valores:

- **Auto (programa)**: la unidad sigue su programa semanal y sus sensores (ajuste de la aplicación Renson).
- **Manual**: un nivel fijo, el de la unidad en ese momento.
- **Breeze**: el enfriamiento nocturno de verano de Renson (la unidad usa el nivel y la temperatura Breeze
  ajustados en la aplicación).
- **Vacaciones**: la ventilación mínima mientras está fuera.

Volver a **Auto (programa)** devuelve la unidad a su programa.

## Escenas

Disparadores:

- **Filtro por cambiar**: una vez, cuando los días restantes del filtro alcanzan el aviso de la configuración;
  de nuevo solo tras reiniciar el contador. Variables: días restantes, mensaje.
- **CO2 demasiado alto**: cuando el nivel de CO2 supera el umbral al subir; se rearma 100 ppm por debajo. Un
  nivel ya alto al arrancar la integración no lo activa. Variables: CO2 (ppm), umbral, mensaje.

Acciones:

- **Ventilar un rato**: un nivel (1 a 4) durante 5 a 720 minutos, con el temporizador de la unidad, que luego
  vuelve a lo que hacía (tras una ducha, mientras cocina). Salida: el fin del impulso.
- **Reiniciar el contador del filtro**: tras cambiar el filtro, los días restantes vuelven a la duración del
  filtro de la unidad. Salida: los días restantes.

El nivel y el modo también son acciones de aparato normales en las escenas («Controlar un aparato»).

## Widget del panel

El widget **Ventilación Renson** muestra la unidad de un vistazo: las casillas de CO2, humedad y temperaturas,
el modo, el nivel, el temporizador en curso, los días restantes del filtro (en naranja cerca del final) y el
bypass. Sus botones: **Programa** (Auto), **Breeze**, **Impulso** (nivel 4 durante 15, 30 o 60 minutos) y,
oculto por defecto, **Filtro cambiado** (pide confirmación). Los ajustes eligen los botones y pueden ocultar las casillas y la lista de estado.

## Límites

- Solo red local: Gladys debe alcanzar la unidad en su dirección IP (sin descubrimiento).
- La integración lee la unidad cada 10 a 60 segundos y solo escribe lo que usted pide. La API local no tiene
  contraseña: cualquier aparato de su red puede alcanzarla, como con la aplicación Renson.
- El programa semanal, los ajustes Breeze, las horas de día y de noche y los ajustes de contaminación siguen en
  la aplicación Renson.
- El disparador de CO2 requiere la opción de sensor CO2.

## Solución de problemas

- **Ninguna unidad Renson responde**: compruebe la dirección IP (abra
  `http://<dirección>/JSON/ModifiedItems?wsn=150324488709` desde un ordenador de la red: debe responder una
  larga lista JSON) y que Gladys está en la misma red.
- **Falta un valor**: la unidad no lo indica, o fuera de rango (sensor no instalado).
- Registros: **Integraciones → Renson Endura Delta → Registros**; `LOG_LEVEL=debug` para cada lectura.

## Créditos

La API y sus formatos vienen de la biblioteca
[renson-endura-delta](https://github.com/jimmyd-be/Renson-endura-delta-library) (MIT) de jimmyd-be, y de la
integración `renson` de Home Assistant (Apache 2.0). Renson y Endura son marcas de Renson. Integración bajo
licencia Apache 2.0.
