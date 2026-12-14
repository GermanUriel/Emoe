# emoe · Planificador de comidas (Angular)

Versión en **Angular 19** (componente standalone, TypeScript) de la app del video: tienda, personas, presupuesto en MXN, gustos, dietas, cocina ilustrada, plan de comidas, planificador semanal y lista de la compra.

## Requisitos (una sola vez)
1. **Node.js 20 o 22 LTS** → https://nodejs.org
2. **Visual Studio Code** con la extensión **Angular Language Service** (autor: Angular). Dentro de VS Code: Extensiones (Ctrl+Shift+X) → busca "Angular Language Service" → Instalar.

## Cómo ejecutarla
1. Descomprime el ZIP y abre la carpeta `despensa-angular` en VS Code (**Archivo → Abrir carpeta**).
2. Abre la terminal de VS Code y ejecuta:
   ```
   npm install --legacy-peer-deps
   npm start
   ```
   Esto inicia Angular y el servidor local de la API. (`npm install` necesita internet y tarda un par de minutos; solo se hace la primera vez.) Se requiere `--legacy-peer-deps` porque las versiones de Angular y CDK declaradas en el proyecto tienen dependencias peer incompatibles.
3. Abre http://localhost:4200 si no se abre automáticamente.

`npm start` inicia Angular y el servidor de recetas. `npm run start:app` hace lo mismo. Si necesitas ejecutarlos por separado, abre dos terminales: `npm run start:api` para el servidor y `ng serve` para Angular. Las consultas del navegador van directamente al servidor local en el puerto 3001.

## Publicar en Vercel
Importa este repositorio en Vercel y despliega la rama deseada. `vercel.json` configura la compilación Angular, el directorio de salida y la API serverless; no se necesita dejar esta computadora encendida. En la configuración del proyecto agrega `SPOONACULAR_API_KEY` como variable de entorno y vuelve a desplegar para habilitar las recetas en vivo.

## Persistencia de datos
En local, las preferencias, el plan semanal, las recetas guardadas y la lista se sincronizan con SQLite en `data/emoe.sqlite`. La app crea la base y migra automáticamente los datos existentes del localStorage del navegador al primer inicio. Para cambiar la ruta, configura `USER_DATA_DB`.

En Vercel, los datos se guardan en el `localStorage` del navegador: se conservan en ese navegador, pero no se sincronizan entre dispositivos.

## Configurar la API de recetas
El plan semanal y las búsquedas para añadir recetas consultan Spoonacular en vivo. Para habilitarlos, copia `.env.example` como `.env` y configura una clave válida:

```
SPOONACULAR_API_KEY=tu_clave
```

La traducción usa MyMemory, un servicio externo con nivel gratuito anónimo de hasta 5.000 caracteres al día, sin registrar tarjeta ni configurar otra clave. El límite puede agotarse y el servicio puede no estar disponible; en ese caso la app muestra un error y no presenta los textos de Spoonacular en inglés. Los nombres e ingredientes se guardan en caché mientras el servidor está activo para evitar traducciones repetidas. Los textos de recetas se envían a MyMemory para traducirse; no incluyas información personal en las búsquedas.

Los nombres de platillos, ingredientes, unidades e instrucciones se traducen al español antes de mostrarse. Usa el botón **Ver receta** o **Receta** para cargar los pasos de preparación de Spoonacular traducidos al español y las cantidades ajustadas al número de personas.

Spoonacular tiene una cuota de uso asociada a cada clave. Si se agota, la app muestra un mensaje para esperar al reinicio o configurar una clave con más créditos; la búsqueda del plan solicita como máximo 20 resultados por consulta para moderar el consumo.

Para generar la versión de producción: `npm run build` (queda en `dist/`).

## Estructura
```
despensa-angular/
├─ package.json · angular.json · tsconfig*.json
├─ public/assets/        ← ilustraciones SVG (cocina, iconos, tiendas y recursos heredados)
└─ src/
   ├─ index.html · main.ts · styles.css
   └─ app/
      ├─ app.ts          ← lógica del componente (estado, plan, lista de la compra)
      ├─ app.html        ← plantilla con las pantallas
      ├─ services/       ← cliente de la API de nutrición
      └─ data/           ← electrodomésticos y tiendas
├─ server.js             ← servidor proxy para Spoonacular (puerto 3001)
```

## Qué viene de la API y qué es estimado
- Las recetas nuevas del plan y las que se añaden desde el planificador vienen de Spoonacular: nombres, imágenes e ingredientes de búsqueda; el servidor carga las instrucciones desde el endpoint de información de Spoonacular antes de traducirlas con MyMemory, sujeto a su límite gratuito diario.
- Los costes por ración son **estimaciones locales** calculadas según los ingredientes y cantidades, con precios promedio aproximados en MXN; no son precios de tiendas ni precios devueltos por Spoonacular. El plan suma esas estimaciones por persona y avisa si los cinco platillos rebasan el presupuesto. Las búsquedas de recetas adicionales respetan el presupuesto restante. El inventario por tienda tampoco se consulta en una API.
- Para reducir repeticiones, el cliente prioriza recetas que no se hayan mostrado recientemente y combina resultados actuales con recetas completas de Spoonacular guardadas en el localStorage de este navegador. Si Spoonacular entrega menos de cinco, completa el plan con recetas guardadas. No se incluyen recetas genéricas inventadas; si no hay cinco recetas reales disponibles, muestra el motivo y conserva el plan anterior.
- Los planes antiguos sin recetas guardadas de Spoonacular se limpian al actualizar y la app vuelve al último paso para generar uno en vivo; no se muestran como sustituto.
- Los logos de tiendas son rótulos de texto (no los logos oficiales). Las recetas nuevas usan imágenes de Spoonacular; si el API no incluye imagen, la app muestra la ilustración general de cocina.
- Tus selecciones, el plan, la lista y un historial limitado de recetas recientes se guardan en el navegador (localStorage).
