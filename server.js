require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const app = express();
const PORT = Number(process.env.PORT || 3001);
const isVercel = process.env.VERCEL === '1';
let getUserState;
let saveUserState;

if (!isVercel) {
  const Database = require('better-sqlite3');
  const databasePath = process.env.USER_DATA_DB || path.join(__dirname, 'data', 'emoe.sqlite');
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  database.pragma('journal_mode = WAL');
  database.exec(`
    CREATE TABLE IF NOT EXISTS user_app_state (
      user_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  getUserState = database.prepare('SELECT state_json FROM user_app_state WHERE user_id = ?');
  saveUserState = database.prepare(`
    INSERT INTO user_app_state (user_id, state_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      state_json = excluded.state_json,
      updated_at = excluded.updated_at
  `);
}

const DIET_KEYS = {
  vegan: 'vegano',
  vegetarian: 'vegetariano',
  pescetarian: 'pescetariano',
  'gluten free': 'singluten',
  'dairy free': 'sinlacteos'
};

function normalizeIngredientName(value) {
  return (value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ');
}

function aisleForIngredient(name) {
  const value = normalizeIngredientName(name);
  if (/(pollo|chicken|pescado|fish|salmon|langostino|shrimp|prawn|atun|tuna|carne|beef|pork|res|meat)/.test(value)) return 'C';
  if (/(huevo|egg|queso|cheese|mantequilla|butter|yogur|yogurt|crema|cream|leche|milk)/.test(value)) return 'L';
  if (/(lechuga|lettuce|aguacate|avocado|jitomate|tomato|pepino|cucumber|limon|lemon|lime|pineapple|espinaca|spinach|brocoli|broccoli|pimiento|pepper|cebolla|onion|ajo|garlic|zanahoria|carrot|calabaza|squash|tomatillo|cilantro|coriander|hongos|mushroom|perejil|parsley|frijoles|beans|garbanzos|chickpea|lentejas|lentil|potato|papa|pea|guisante)/.test(value)) return 'F';
  return 'D';
}

function applianceForEquipment(name) {
  const value = normalizeIngredientName(name);
  if (/(air fryer|fryer)/.test(value)) return 'freidora';
  if (/(oven)/.test(value)) return 'horno';
  if (/(pressure cooker)/.test(value)) return 'olla-presion';
  if (/(slow cooker|crock pot)/.test(value)) return 'olla-lenta';
  if (/(blender)/.test(value)) return 'licuadora';
  if (/(food processor)/.test(value)) return 'procesador';
  if (/(stand mixer|electric mixer)/.test(value)) return 'batidora';
  if (/(microwave)/.test(value)) return 'microondas';
  if (/(toaster)/.test(value)) return 'tostadora';
  if (/(kettle)/.test(value)) return 'hervidor';
  if (/(stove|pan|skillet|pot|saucepan)/.test(value)) return 'fogon';
  return '';
}

function recipeMoods(item, nutrition, readyInMinutes, servings) {
  const moods = [];
  const text = normalizeIngredientName(`${item.title || ''} ${item.summary || ''} ${(item.dishTypes || []).join(' ')}`);
  if (readyInMinutes <= 30) moods.push('rapido');
  if (nutrition.calories <= 500) moods.push('bajo');
  if (nutrition.protein >= 25) moods.push('proteina');
  if (nutrition.fiber >= 5) moods.push('gut');
  if (servings >= 4 || /(family|casserole|one pot)/.test(text)) moods.push('familia');
  if (/(soup|stew|curry|pasta|risotto|casserole|comfort)/.test(text)) moods.push('comfort');
  if (/(burger|pizza|taco|fries|fried rice|takeout|nugget|burrito|quesadilla|wings)/.test(text)) moods.push('fakeaway');
  return moods;
}

function recipeInstructions(item) {
  const steps = (item.analyzedInstructions || [])
    .flatMap(instruction => instruction.steps || [])
    .map(step => typeof step.step === 'string' ? step.step.trim() : '')
    .filter(Boolean);
  if (steps.length) return steps;

  if (typeof item.instructions !== 'string' || !item.instructions.trim()) return [];
  const text = item.instructions
    .replace(/<\/(?:li|p|div|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? [text] : [];
}

function estimatedIngredientCost(ingredient, servings) {
  const name = normalizeIngredientName(ingredient.name || ingredient.originalName || '');
  const unit = normalizeIngredientName(ingredient.unitLong || ingredient.unit || '');
  const amount = Number(ingredient.amount) / servings;
  if (!Number.isFinite(amount) || amount <= 0) return 0;

  if (/(egg|huevo)/.test(name)) return amount * 6;
  if (/(tortilla)/.test(name)) return amount * 3;
  if (/(slice|bread|pan)/.test(name) && /(slice|piece|rebanada)/.test(unit)) return amount * 4;

  let pricePerKg = 90;
  if (/(salmon|lobster|crab|shrimp|prawn|scallop|langostino|pulpo|octopus)/.test(name)) pricePerKg = 420;
  else if (/(tuna|atun)/.test(name)) pricePerKg = 260;
  else if (/(fish|pescado|cod|tilapia)/.test(name)) pricePerKg = 240;
  else if (/(beef|res|steak|lamb|cordero)/.test(name)) pricePerKg = 300;
  else if (/(chicken|pollo|turkey|pavo)/.test(name)) pricePerKg = 160;
  else if (/(pork|cerdo|ham|jamon)/.test(name)) pricePerKg = 180;
  else if (/(tofu|tempeh)/.test(name)) pricePerKg = 190;
  else if (/(nut|almond|walnut|cashew|pistachio|nuez|almendra)/.test(name)) pricePerKg = 380;
  else if (/(cheese|queso|feta|parmesan|mozzarella)/.test(name)) pricePerKg = 260;
  else if (/(oil|aceite)/.test(name)) pricePerKg = 180;
  else if (/(milk|leche|cream|crema|yogurt|yogur)/.test(name)) pricePerKg = 85;
  else if (/(bean|frijol|chickpea|garbanzo|lentil|lenteja)/.test(name)) pricePerKg = 95;
  else if (/(rice|arroz|pasta|noodle|oat|avena|flour|harina)/.test(name)) pricePerKg = 55;
  else if (/(spice|seasoning|salt|pepper|cumin|paprika|oregano|thyme|basil|canela|sal|pimienta)/.test(name)) pricePerKg = 220;
  else if (/(vegetable|tomato|onion|garlic|potato|spinach|lettuce|carrot|broccoli|pepper|mushroom|fruit|apple|lemon|lime|avocado|jitomate|cebolla|ajo|papa|zanahoria|aguacate)/.test(name)) pricePerKg = 80;

  let grams = amount;
  if (/(kg|kilogram)/.test(unit)) grams *= 1000;
  else if (/(ounce| oz)/.test(` ${unit}`)) grams *= 28.35;
  else if (/(pound| lb)/.test(` ${unit}`)) grams *= 453.6;
  else if (/(ml|milliliter)/.test(unit)) grams *= 1;
  else if (/(liter|litre|^l$)/.test(unit)) grams *= 1000;
  else if (/(cup|taza)/.test(unit)) grams *= /(rice|arroz|pasta|oat|avena)/.test(name) ? 180 : 150;
  else if (/(tablespoon|tbsp|cucharada)/.test(unit)) grams *= 15;
  else if (/(teaspoon|tsp|cucharadita)/.test(unit)) grams *= 5;
  else if (/(clove|diente)/.test(unit)) grams *= 4;
  else if (/(pinch|dash)/.test(unit)) grams *= 1;
  else if (/(piece|whole|large|medium|small|unit|rebanada)/.test(unit)) {
    grams *= /(egg|huevo)/.test(name) ? 50 : /(garlic|ajo)/.test(name) ? 5 : /(cheese|queso)/.test(name) ? 30 : 150;
  } else if (!/(g|gram)/.test(unit)) {
    grams = amount >= 10 ? amount : amount * 100;
  }

  return grams * pricePerKg / 1000;
}

function estimateRecipeCost(item, servings) {
  const ingredients = Array.isArray(item.extendedIngredients) ? item.extendedIngredients : [];
  const ingredientCost = ingredients.reduce((total, ingredient) =>
    total + estimatedIngredientCost(ingredient, servings), 0);
  return Math.max(50, Math.round((ingredientCost + 25) / 5) * 5);
}

function recipePreferenceScore(recipe, diets, moods, appliances) {
  const dietScore = diets.reduce((score, diet) => score + (recipe.diets.includes(diet) ? 20 : 0), 0);
  const moodScore = moods.length && moods.some(mood => recipe.moods.includes(mood)) ? 10 : 0;
  const applianceScore = recipe.needs.reduce((score, appliance) =>
    score + (appliances.includes(appliance) ? 5 : 0), 0);
  return dietScore + moodScore + applianceScore;
}

function bestRecipeSet(recipes, people, budget, count, diets, moods, appliances) {
  const maxCost = Math.floor(budget);
  const options = recipes
    .map(recipe => ({
      recipe,
      cost: Math.ceil(recipe.cost * people),
      score: recipePreferenceScore(recipe, diets, moods, appliances)
    }))
    .filter(option => option.cost <= maxCost);
  const best = Array.from({ length: count + 1 }, () => new Map());
  best[0].set(0, { score: 0, recipes: [] });

  for (const option of options) {
    for (let selected = count - 1; selected >= 0; selected--) {
      for (const [spent, state] of best[selected]) {
        const nextSpent = spent + option.cost;
        if (nextSpent > maxCost) continue;
        const existing = best[selected + 1].get(nextSpent);
        const nextState = { score: state.score + option.score, recipes: [...state.recipes, option.recipe] };
        if (!existing || nextState.score > existing.score) {
          best[selected + 1].set(nextSpent, nextState);
        }
      }
    }
  }

  let selected = null;
  let spent = -1;
  for (const [cost, state] of best[count]) {
    if (!selected || state.score > selected.score || (state.score === selected.score && cost > spent)) {
      selected = state;
      spent = cost;
    }
  }
  return selected?.recipes || [];
}

async function fetchSpoonacularResults(params) {
  const response = await fetch(`https://api.spoonacular.com/recipes/complexSearch?${params.toString()}`);
  if (!response.ok) {
    console.error(`Spoonacular request failed with status ${response.status}.`);
    if (response.status === 402) {
      throw new Error('Spoonacular agotó la cuota disponible de la API. Espera a que se reinicie o configura una clave con más créditos.');
    }
    throw new Error(`Spoonacular rechazó la consulta (HTTP ${response.status}).`);
  }
  const payload = await response.json();
  return Array.isArray(payload?.results) ? payload.results : [];
}

async function fetchSpoonacularRecipeDetails(ids) {
  const params = new URLSearchParams({
    apiKey: process.env.SPOONACULAR_API_KEY,
    ids: ids.join(','),
    includeNutrition: 'true'
  });
  const response = await fetch(`https://api.spoonacular.com/recipes/informationBulk?${params.toString()}`);
  if (!response.ok) {
    console.error(`Spoonacular recipe details request failed with status ${response.status}.`);
    if (response.status === 402) {
      throw new Error('Spoonacular agotó la cuota disponible de la API. Espera a que se reinicie o configura una clave con más créditos.');
    }
    throw new Error(`Spoonacular no pudo cargar las instrucciones de las recetas (HTTP ${response.status}).`);
  }
  const payload = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('Spoonacular devolvió una respuesta inválida al cargar las instrucciones.');
  }
  return payload;
}

function mapSpoonacularRecipe(item) {
  if (!item?.id || typeof item.title !== 'string') throw new Error('Spoonacular devolvió una receta sin nombre o identificador.');
  const servings = Number(item.servings);
  const readyInMinutes = Number(item.readyInMinutes);
  if (!Number.isFinite(servings) || servings <= 0 || !Number.isFinite(readyInMinutes) || readyInMinutes <= 0) {
    throw new Error('Spoonacular devolvió datos incompletos de porciones o preparación.');
  }
  const ingredients = Array.isArray(item.extendedIngredients) ? item.extendedIngredients : [];
  if (!ingredients.length) throw new Error('Spoonacular no devolvió ingredientes para esta receta.');
  const mappedIngredients = ingredients.map(ingredient => {
    const name = ingredient.name || ingredient.originalName;
    const amount = Number(ingredient.amount);
    if (!name || !Number.isFinite(amount)) throw new Error('Spoonacular devolvió un ingrediente inválido.');
    return [
      name,
      amount / servings,
      ingredient.unitLong || ingredient.unit || '',
      aisleForIngredient(name)
    ];
  });
  const nutrients = item.nutrition?.nutrients || [];
  const nutrientAmount = name => {
    const nutrient = nutrients.find(value => value.name === name);
    const amount = Number(nutrient?.amount);
    return Number.isFinite(amount) ? amount : undefined;
  };
  const nutritionValues = {
    calories: nutrientAmount('Calories'),
    protein: nutrientAmount('Protein'),
    carbs: nutrientAmount('Carbohydrates'),
    fat: nutrientAmount('Fat'),
    fiber: nutrientAmount('Fiber')
  };
  const hasNutrition = ['calories', 'protein', 'carbs', 'fat'].every(key => Number.isFinite(nutritionValues[key]));
  return {
    id: `api-${item.id}`,
    name: item.title,
    image: typeof item.image === 'string' ? item.image : undefined,
    cost: estimateRecipeCost(item, servings),
    costEstimateVersion: 2,
    moods: recipeMoods(item, nutritionValues, readyInMinutes, servings),
    diets: (Array.isArray(item.diets) ? item.diets : [])
      .map(value => DIET_KEYS[String(value).toLowerCase()])
      .filter(Boolean),
    needs: [...new Set((item.analyzedInstructions || [])
      .flatMap(instruction => instruction.steps || [])
      .flatMap(step => step.equipment || [])
      .map(equipment => applianceForEquipment(equipment.name))
      .filter(Boolean))],
    ings: mappedIngredients,
    instructions: recipeInstructions(item),
    translated: false,
    ...(hasNutrition ? { nutrition: nutritionValues } : {})
  };
}

const translationCache = new Map();
let activeTranslations = 0;
const translationWaiters = [];

async function withTranslationSlot(work) {
  if (activeTranslations >= 3) await new Promise(resolve => translationWaiters.push(resolve));
  else activeTranslations++;
  try {
    return await work();
  } finally {
    const next = translationWaiters.shift();
    if (next) next();
    else activeTranslations--;
  }
}

function splitTranslationText(value) {
  if (Buffer.byteLength(value, 'utf8') <= 450) return [value];
  const chunks = [];
  let chunk = '';
  for (const word of value.split(/(\s+)/)) {
    if (chunk && Buffer.byteLength(chunk + word, 'utf8') > 450) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += word;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

async function translateChunk(value) {
  const cached = translationCache.get(value);
  if (cached) return cached;

  const translation = withTranslationSlot(async () => {
    const params = new URLSearchParams({ q: value, langpair: 'en|es' });
    let response;
    try {
      response = await fetch(`https://api.mymemory.translated.net/get?${params.toString()}`, {
        signal: AbortSignal.timeout(15000)
      });
    } catch {
      throw new Error('No se pudo conectar con el servicio gratuito de traducción. Inténtalo de nuevo más tarde.');
    }
    if (!response.ok) {
      console.error(`MyMemory translation request failed with status ${response.status}.`);
      throw new Error('El servicio gratuito de traducción no está disponible en este momento.');
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error('El servicio gratuito de traducción devolvió una respuesta inválida.');
    }
    const translatedText = payload?.responseData?.translatedText;
    if (Number(payload?.responseStatus) !== 200 || typeof translatedText !== 'string' || !translatedText.trim()) {
      throw new Error('No se pudo traducir el contenido al español. El servicio gratuito puede haber alcanzado su límite diario.');
    }
    return translatedText
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>');
  });
  translationCache.set(value, translation);
  try {
    return await translation;
  } catch (error) {
    translationCache.delete(value);
    throw error;
  }
}

async function translateToSpanish(values) {
  return Promise.all(values.map(async value => {
    const chunks = splitTranslationText(value);
    return (await Promise.all(chunks.map(translateChunk))).join(' ');
  }));
}

async function translateRecipe(recipe) {
  const values = [recipe.name];
  const ingredientIndexes = recipe.ings.map(ingredient => {
    const nameIndex = values.push(String(ingredient[0])) - 1;
    const unitIndex = ingredient[2] ? values.push(String(ingredient[2])) - 1 : -1;
    return { nameIndex, unitIndex };
  });
  const instructionStart = values.length;
  values.push(...recipe.instructions);
  const translated = await translateToSpanish(values);

  recipe.name = translated[0];
  recipe.ings = recipe.ings.map((ingredient, index) => [
    translated[ingredientIndexes[index].nameIndex],
    ingredient[1],
    ingredientIndexes[index].unitIndex === -1 ? '' : translated[ingredientIndexes[index].unitIndex],
    ingredient[3]
  ]);
  recipe.instructions = translated.slice(instructionStart);
  recipe.translated = true;
  return recipe;
}

function spanishApiError(error, fallback) {
  const message = error instanceof Error ? error.message : '';
  return message || fallback;
}

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,PUT,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '5mb' }));

app.get('/api/user-state/:userId', (req, res) => {
  if (!getUserState) {
    return res.status(503).json({ error: 'El estado de la app se guarda en el navegador cuando está desplegada.' });
  }
  const { userId } = req.params;
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(userId)) {
    return res.status(400).json({ error: 'El identificador del navegador no es válido.' });
  }
  try {
    const row = getUserState.get(userId);
    return res.json({ state: row ? JSON.parse(row.state_json) : null });
  } catch (error) {
    console.error('Could not read user state from SQLite:', error);
    return res.status(500).json({ error: 'No se pudieron recuperar los datos de SQLite.' });
  }
});

app.put('/api/user-state/:userId', (req, res) => {
  if (!saveUserState) {
    return res.status(503).json({ error: 'El estado de la app se guarda en el navegador cuando está desplegada.' });
  }
  const { userId } = req.params;
  const { state } = req.body || {};
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(userId)) {
    return res.status(400).json({ error: 'El identificador del navegador no es válido.' });
  }
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return res.status(400).json({ error: 'El estado de usuario debe ser un objeto JSON.' });
  }
  try {
    saveUserState.run(userId, JSON.stringify(state), new Date().toISOString());
    return res.json({ ok: true });
  } catch (error) {
    console.error('Could not save user state to SQLite:', error);
    return res.status(500).json({ error: 'No se pudieron guardar los datos en SQLite.' });
  }
});

app.get('/api/nutrition/health', (req, res) => {
  res.json({ ok: true, service: 'nutrition-proxy' });
});

app.get('/api/nutrition/recipes/:id', async (req, res) => {
  const apiKey = process.env.SPOONACULAR_API_KEY;
  const id = req.params.id;
  if (!/^\d+$/.test(id)) return res.status(400).json({ error: 'El identificador de la receta no es válido.' });
  if (!apiKey || apiKey === 'tu_clave_aqui' || apiKey === 'tu_clave') {
    return res.status(503).json({ error: 'Configura una clave válida en la variable de entorno SPOONACULAR_API_KEY.' });
  }

  try {
    const params = new URLSearchParams({ apiKey, includeNutrition: 'true' });
    const response = await fetch(`https://api.spoonacular.com/recipes/${id}/information?${params.toString()}`);
    if (!response.ok) {
      console.error(`Spoonacular recipe detail request failed with status ${response.status}.`);
      return res.status(502).json({ error: `Spoonacular no pudo cargar la receta (HTTP ${response.status}).` });
    }
    const recipe = await translateRecipe(mapSpoonacularRecipe(await response.json()));
    return res.json({ recipe, source: 'spoonacular' });
  } catch (error) {
    console.error('Recipe detail could not be fetched or translated.');
    return res.status(502).json({ error: spanishApiError(error, 'No se pudo cargar y traducir la receta al español.') });
  }
});

app.get('/api/nutrition/search', async (req, res) => {
  const query = String(req.query.query || '').trim();
  const diet = String(req.query.diet || '').trim();
  const intolerances = String(req.query.intolerances || '').trim();
  const moods = String(req.query.moods || '').split(',').filter(Boolean);
  const appliances = String(req.query.appliances || '').split(',').filter(Boolean);
  const requestedNumber = Number.parseInt(String(req.query.number || '5'), 10);
  const number = Number.isFinite(requestedNumber) ? Math.min(10, Math.max(1, requestedNumber)) : 5;
  const people = Math.max(1, Number.parseInt(String(req.query.people || '1'), 10) || 1);
  const budget = req.query.budget === undefined ? Number.POSITIVE_INFINITY : Number(req.query.budget);
  const apiKey = process.env.SPOONACULAR_API_KEY;

  if (!Number.isFinite(budget) && budget !== Number.POSITIVE_INFINITY || budget < 0) {
    return res.status(400).json({ error: 'El presupuesto debe ser un número válido mayor o igual a cero.' });
  }
  if (!apiKey || apiKey === 'tu_clave_aqui' || apiKey === 'tu_clave') {
    return res.status(503).json({ error: 'Configura una clave válida en la variable de entorno SPOONACULAR_API_KEY.' });
  }
  try {
    const params = new URLSearchParams({
      apiKey,
      number: String(query ? number : 20),
      type: 'main course',
      addRecipeInformation: 'true',
      fillIngredients: 'true',
      addRecipeNutrition: 'true'
    });
    if (query) params.set('query', query);
    if (diet) params.set('diet', diet);
    if (intolerances) params.set('intolerances', intolerances);
    const mapCandidates = results => results.flatMap(item => {
      try {
        const recipe = mapSpoonacularRecipe(item);
        if ((query && moods.length && !moods.some(mood => recipe.moods.includes(mood))) ||
            (query && !recipe.needs.every(appliance => appliances.includes(appliance)))) return [];
        return [recipe];
      } catch (error) {
        console.warn(`Skipping incomplete Spoonacular recipe ${item?.id || 'without id'}: ${
          error instanceof Error ? error.message : 'invalid recipe data'
        }`);
        return [];
      }
    });
    const strictResults = await fetchSpoonacularResults(params);
    let candidates = mapCandidates(strictResults);
    const requestedDiets = diet.split(',').map(value => DIET_KEYS[value]).filter(Boolean);
    let selected = query ? candidates : bestRecipeSet(candidates, people, budget, 5, requestedDiets, moods, appliances);

    if (!query && selected.length < 5) {
      const broaderParams = new URLSearchParams(params);
      broaderParams.delete('diet');
      broaderParams.delete('intolerances');
      let broaderResults = [];
      if (diet || intolerances) broaderResults = await fetchSpoonacularResults(broaderParams);
      let byId = new Map([...candidates, ...mapCandidates(broaderResults)].map(recipe => [recipe.id, recipe]));
      candidates = [...byId.values()];
      selected = bestRecipeSet(candidates, people, budget, 5, requestedDiets, moods, appliances);

      if (selected.length < 5) {
        broaderParams.delete('type');
        broaderResults = await fetchSpoonacularResults(broaderParams);
        byId = new Map([...candidates, ...mapCandidates(broaderResults)].map(recipe => [recipe.id, recipe]));
        candidates = [...byId.values()];
        selected = bestRecipeSet(candidates, people, budget, 5, requestedDiets, moods, appliances);
      }
    }
    if (!query && selected.length < 5) {
      const selectedIds = new Set(selected.map(recipe => recipe.id));
      const additional = candidates
        .filter(recipe => !selectedIds.has(recipe.id))
        .sort((a, b) =>
          Number(b.cost * people <= budget) - Number(a.cost * people <= budget) ||
          recipePreferenceScore(b, requestedDiets, moods, appliances) -
            recipePreferenceScore(a, requestedDiets, moods, appliances) ||
          a.cost - b.cost
        )
        .slice(0, 5 - selected.length);
      selected = [...selected, ...additional];
    }
    const targetCount = query ? selected.length : 5;
    const fallbackCandidates = candidates
      .filter(recipe => !selected.some(chosen => chosen.id === recipe.id))
      .sort((a, b) =>
        recipePreferenceScore(b, requestedDiets, moods, appliances) -
        recipePreferenceScore(a, requestedDiets, moods, appliances) ||
        b.cost - a.cost
      );
    const queue = [...selected, ...fallbackCandidates];
    const translated = [];
    const attempted = new Set();
    let translationError;

    while (queue.length && translated.length < targetCount) {
      const batch = [];
      while (queue.length && batch.length < 5 && translated.length + batch.length < targetCount) {
        const recipe = queue.shift();
        if (attempted.has(recipe.id)) continue;
        attempted.add(recipe.id);
        batch.push(recipe);
      }
      if (!batch.length) continue;

      const details = await fetchSpoonacularRecipeDetails(batch.map(recipe => recipe.id.slice(4)));
      const detailsById = new Map(details.map(item => [`api-${item.id}`, item]));
      for (const candidate of batch) {
        const detail = detailsById.get(candidate.id);
        if (!detail) {
          console.warn(`Spoonacular did not return details for recipe ${candidate.id}.`);
          continue;
        }
        try {
          const recipe = mapSpoonacularRecipe(detail);
          if (!recipe.instructions.length) {
            console.warn(`Spoonacular did not provide instructions for recipe ${candidate.id}.`);
            continue;
          }
          translated.push(await translateRecipe(recipe));
        } catch (error) {
          translationError ||= error;
          console.warn(`Skipping Spoonacular recipe ${candidate.id} because it could not be completed: ${
            error instanceof Error ? error.message : 'unknown recipe error'
          }`);
        }
      }
    }

    if (!translated.length && translationError) throw translationError;
    return res.json({ results: translated, source: 'spoonacular' });
  } catch (error) {
    console.error('Spoonacular recipe search failed:', error);
    return res.status(502).json({ error: spanishApiError(error, 'No se pudieron cargar y traducir las recetas al español.') });
  }
});

if (!isVercel) {
  app.listen(PORT, () => {
    console.log(`Nutrition API proxy running on http://localhost:${PORT}`);
  });
}

module.exports = { app };
