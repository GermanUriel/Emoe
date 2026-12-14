import { API_BASE_URL } from './api-base-url';

export interface Recipe {
  id: string;
  name: string;
  cost: number;
  costEstimateVersion?: number;
  moods: string[];
  diets: string[];
  needs: string[];
  ings: any[][];
  instructions?: string[];
  translated?: boolean;
  image?: string;
  nutrition?: { calories: number; protein: number; carbs: number; fat: number; fiber?: number };
}

export type NutritionSearchSource = 'spoonacular' | 'cached' | 'mixed';

export interface NutritionSearchResponse {
  results: Recipe[];
  source: NutritionSearchSource;
  fallbackReason?: string;
}

interface NutritionApiPayload {
  results: Recipe[];
  source: string;
  error?: string;
}

interface NutritionRecipePayload {
  recipe: Recipe;
  source: string;
  error?: string;
}

const DIET_FILTERS: Record<string, string> = {
  vegano: 'vegan',
  vegetariano: 'vegetarian',
  pescetariano: 'pescetarian'
};

const INTOLERANCE_FILTERS: Record<string, string> = {
  singluten: 'gluten',
  sinlacteos: 'dairy'
};

export class NutritionApiService {
  static async searchRecipes(
    query = '',
    profile: { diets?: string[]; moods?: string[]; appliances?: string[]; people?: number; budget?: number; cachedRecipes?: Recipe[]; recentlyShownIds?: string[] } = {},
    number = 5
  ): Promise<NutritionSearchResponse> {
    const params = new URLSearchParams({ number: String(number) });
    const normalizedQuery = query.trim();
    if (normalizedQuery) params.set('query', normalizedQuery);

    const diets = (profile.diets || [])
      .map(diet => DIET_FILTERS[diet])
      .filter((diet): diet is string => Boolean(diet));
    if (diets.length) params.set('diet', diets.join(','));
    const intolerances = (profile.diets || [])
      .map(diet => INTOLERANCE_FILTERS[diet])
      .filter((intolerance): intolerance is string => Boolean(intolerance));
    if (intolerances.length) params.set('intolerances', intolerances.join(','));
    if (profile.moods?.length) params.set('moods', profile.moods.join(','));
    if (profile.appliances?.length) params.set('appliances', profile.appliances.join(','));
    if (profile.people) params.set('people', String(profile.people));
    if (profile.budget !== undefined) params.set('budget', String(profile.budget));

    let onlineResults: Recipe[] = [];
    let fallbackReason = '';
    try {
      const response = await fetch(`${API_BASE_URL}/nutrition/search?${params.toString()}`);
      let data: NutritionApiPayload;
      try {
        data = await response.json() as NutritionApiPayload;
      } catch {
        throw new Error(`El API de recetas devolvió una respuesta inválida (HTTP ${response.status}).`);
      }
      if (!response.ok) throw new Error(data.error || `No se pudo consultar Spoonacular (${response.status}).`);
      if (data.source !== 'spoonacular' || !Array.isArray(data.results)) {
        throw new Error('El servidor devolvió una respuesta inválida de Spoonacular.');
      }

      onlineResults = data.results.map(item => {
        if (!item || item.translated !== true || typeof item.id !== 'string' ||
            typeof item.name !== 'string' || !Number.isFinite(item.cost) ||
            !Array.isArray(item.ings) ||
            item.ings.some(ingredient => !Array.isArray(ingredient) || typeof ingredient[0] !== 'string')) {
          throw new Error('El servidor no devolvió una receta completa traducida al español.');
        }
        return {
          ...item,
          needs: Array.isArray(item.needs) ? item.needs : [],
          diets: Array.isArray(item.diets) ? item.diets : [],
          ings: Array.isArray(item.ings) ? item.ings : []
        };
      });
      if (onlineResults.length < number) {
        fallbackReason = `Spoonacular solo entregó ${onlineResults.length} de ${number} recetas completas.`;
      }
    } catch (error) {
      fallbackReason = error instanceof Error ? error.message : 'Spoonacular no está disponible.';
      console.warn('Spoonacular search failed; checking saved Spoonacular recipes.', fallbackReason);
    }

    const normalizedSearch = normalizedQuery.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const people = Math.max(1, profile.people || 1);
    const existingIds = new Set(onlineResults.map(recipe => recipe.id));
    const moods = profile.moods || [];
    const preferredDiets = profile.diets || [];
    const appliances = profile.appliances || [];
    const candidates = (profile.cachedRecipes || [])
      .filter(recipe => /^api-\d+$/.test(recipe.id) && recipe.translated === true &&
        Array.isArray(recipe.instructions) && Array.isArray(recipe.ings) &&
        recipe.ings.every(ingredient => Array.isArray(ingredient) && typeof ingredient[0] === 'string'))
      .filter(recipe => !existingIds.has(recipe.id))
      .filter(recipe => !normalizedSearch || `${recipe.name} ${recipe.ings.map(ingredient => ingredient[0]).join(' ')}`
        .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(normalizedSearch))
      .map(recipe => ({
        recipe,
        score: preferredDiets.filter(diet => recipe.diets.includes(diet)).length * 20 +
          moods.filter(mood => recipe.moods.includes(mood)).length * 10 +
          recipe.needs.filter(appliance => appliances.includes(appliance)).length * 5
      }));
    const cachedResults = candidates
      .sort((a, b) => {
        const aFitsBudget = profile.budget === undefined || a.recipe.cost * people <= profile.budget;
        const bFitsBudget = profile.budget === undefined || b.recipe.cost * people <= profile.budget;
        return Number(bFitsBudget) - Number(aFitsBudget) ||
          b.score - a.score ||
          a.recipe.cost - b.recipe.cost;
      })
      .map(option => option.recipe);
    const allResults = [...onlineResults, ...cachedResults];
    if (!allResults.length && fallbackReason) throw new Error(fallbackReason);
    const recentlyShown = new Set(profile.recentlyShownIds || []);
    const freshResults = allResults.filter(recipe => !recentlyShown.has(recipe.id));
    const repeatedResults = allResults.filter(recipe => recentlyShown.has(recipe.id));
    const results = [...freshResults, ...repeatedResults].slice(0, number);
    const cachedIds = new Set(cachedResults.map(recipe => recipe.id));
    const usedCachedResults = results.some(recipe => cachedIds.has(recipe.id));

    const source: NutritionSearchSource = usedCachedResults
      ? results.some(recipe => !cachedIds.has(recipe.id)) ? 'mixed' : 'cached'
      : 'spoonacular';
    return { results, source, ...(fallbackReason ? { fallbackReason } : {}) };
  }

  static async getRecipe(id: string): Promise<Recipe> {
    const match = /^api-(\d+)$/.exec(id);
    if (!match) throw new Error('El identificador de la receta no es válido.');

    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/nutrition/recipes/${match[1]}`);
    } catch {
      throw new Error('No se pudo conectar con el API para cargar la receta.');
    }

    let data: NutritionRecipePayload;
    try {
      data = await response.json() as NutritionRecipePayload;
    } catch {
      throw new Error(`El API devolvió una respuesta inválida (HTTP ${response.status}).`);
    }
    if (!response.ok) throw new Error(data.error || `No se pudo cargar la receta (${response.status}).`);
    if (data.source !== 'spoonacular' || data.recipe?.translated !== true ||
        !Number.isFinite(data.recipe.cost) ||
        !Array.isArray(data.recipe.instructions)) {
      throw new Error('El servidor no devolvió una receta completa traducida al español.');
    }
    return data.recipe;
  }
}
