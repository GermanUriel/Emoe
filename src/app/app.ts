import { Component, OnDestroy } from '@angular/core';
import { APPLIANCES } from './data/appliances';
import { STORES } from './data/stores';
import { AppStateApiService } from './services/app-state-api';
import { NutritionApiService, NutritionSearchSource, Recipe } from './services/nutrition-api';

const KEY = 'despensa-angular-v1';
const USER_ID_KEY = 'despensa-angular-local-user-id';
const SAVED = ['view', 'step', 'store', 'people', 'budget', 'moods', 'diets', 'appl', 'plan', 'planMayExceedBudget', 'wk', 'checked', 'extras', 'group', 'hide', 'apiRecipes', 'recentlyShownRecipeIds'] as const;
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const AISLES: any = { F: 'Frutas y verduras', C: 'Carnes y pescados', L: 'Lácteos y huevos', D: 'Despensa' };
const COLORS: any = { 'Frutas y verduras': '#6fae3e', 'Carnes y pescados': '#d9654b', 'Lácteos y huevos': '#e0b33b', 'Despensa': '#b9855a', 'Otros': '#8a8f98' };
const RMAP: Record<string, Recipe> = {};

@Component({ selector: 'app-root', standalone: true, templateUrl: './app.html' })
export class App implements OnDestroy {
  // ----- Estado sincronizado con SQLite en local y guardado en el navegador en Vercel -----
  view = 'onb'; step = 0; store: string | null = null; people = 2; budget = 800;
  moods: string[] = []; diets: string[] = []; appl: string[] = [];
  plan: { u: string; id: string; date: string }[] = []; wk = 0;
  planMayExceedBudget = false;
  checked: Record<string, boolean> = {}; extras: { k: string; name: string }[] = [];
  group = 'dia'; hide = false; recipeSearch = '';
  externalRecipes: Recipe[] = [];
  isLoadingExternal = false;
  externalSource: NutritionSearchSource | null = null;
  externalError = '';
  apiRecipes: Record<string, Recipe> = {};
  recentlyShownRecipeIds: string[] = [];
  planError = '';
  planNotice = '';
  apiTargetDate = '';
  recipeDetailId: string | null = null;
  isLoadingRecipe = false;
  recipeError = '';
  isLoadingSavedRecipes = false;
  savedRecipeError = '';
  // ----- Estado de interfaz -----
  menu = false; sheet: string | null = null; sheetDate = ''; toastMsg = ''; dir = ''; navKey = 0;
  private toastT: any;
  welcomeVisible = true;
  welcomeFading = false;
  private welcomeEndT?: ReturnType<typeof setTimeout>;
  private userId = '';
  private persistenceReady = false;
  persistenceLoading = true;
  persistenceError = '';
  private persistenceQueue: Promise<void> = Promise.resolve();

  readonly MOODS = [['rapido', 'Rápido y fácil'], ['bajo', 'Bajo en calorías'], ['familia', 'Favoritos en familia'], ['comfort', 'Comfort saludable'], ['fakeaway', 'Fakeaway'], ['gut', 'Bueno para el intestino'], ['proteina', 'Rico en proteínas']];
  readonly DIETS = [['vegano', 'Vegano'], ['vegetariano', 'Vegetariano'], ['pescetariano', 'Pescetariano'], ['singluten', 'Sin gluten'], ['sinlacteos', 'Sin lácteos']];
  readonly GROUPS = [['dia', 'Día'], ['reciente', 'Añadido recientemente'], ['az', 'De la A a la Z'], ['receta', 'Receta'], ['pasillo', 'Pasillo']];
  readonly APPLIANCES = APPLIANCES; readonly STORES = STORES; readonly storeList = Object.entries(STORES);
  readonly R = RMAP; readonly COLORS = COLORS; readonly Math = Math;

  constructor() {
    try {
      this.userId = localStorage.getItem(USER_ID_KEY) || '';
      if (!this.userId) {
        this.userId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem(USER_ID_KEY, this.userId);
      }
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) Object.assign(this, saved);
    } catch (error) {
      console.error('Could not read local app state:', error);
      this.persistenceError = 'No se pudieron leer los datos guardados en este navegador.';
    }
    void this.initializePersistence();
  }

  private async initializePersistence() {
    this.persistenceLoading = true;
    this.persistenceError = '';
    try {
      const saved = await AppStateApiService.load(this.userId);
      if (saved) {
        SAVED.forEach(key => {
          if (key in saved) Object.assign(this, { [key]: saved[key] });
        });
      }
      this.normalizeLoadedState();
      await AppStateApiService.save(this.userId, this.savedState());
      this.persistenceReady = true;
      this.persistenceError = '';
      this.save();
      void this.translateSavedPlanRecipes();
    } catch (error) {
      this.persistenceError = error instanceof Error
        ? error.message
        : 'No se pudieron cargar los datos de SQLite.';
      console.error('Could not initialize SQLite persistence:', error);
    } finally {
      this.persistenceLoading = false;
    }
  }

  private normalizeLoadedState() {
    this.apiRecipes = Object.fromEntries(Object.entries(this.apiRecipes)
      .filter(([id, recipe]) => /^api-\d+$/.test(id) && recipe.translated === true));
    this.recentlyShownRecipeIds = Array.isArray(this.recentlyShownRecipeIds)
      ? [...new Set(this.recentlyShownRecipeIds.filter(id => /^api-\d+$/.test(id)))].slice(-60)
      : [];
    Object.assign(RMAP, this.apiRecipes);
    const hasUncachedPlanRecipe = this.plan.some(entry => !this.apiRecipes[entry.id]);
    if (hasUncachedPlanRecipe) {
      this.plan = [];
      if (this.view === 'res' || this.view === 'plan') {
        this.view = 'onb';
        this.step = 5;
      }
    }
    if (!hasUncachedPlanRecipe && !this.planMayExceedBudget) this.enforceBudget();
    localStorage.removeItem('spoonacularApiKey');
    if (this.view === 'load') this.view = 'onb';
    this.apiTargetDate = this.weekDays()[1].ds;
  }

  ngOnDestroy() {
    clearTimeout(this.toastT);
    clearTimeout(this.welcomeEndT);
  }

  start() {
    if (!this.persistenceReady || !this.welcomeVisible || this.welcomeFading) return;
    this.welcomeFading = true;
    this.welcomeEndT = setTimeout(() => this.welcomeVisible = false, 650);
  }

  // ----- Utilidades (también se usan desde la plantilla) -----
  money(n: number) { return new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' MX$'; }
  money0(n: number) { return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(n) + ' MX$'; }
  iso(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  parse(s: string) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  weekStart(off: number) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay() + off * 7); return d; }
  addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  dayLabel(s: string) { const d = this.parse(s); return `${DAYS[d.getDay()]} ${d.getDate()}`; }
  dayName(s: string) { return DAYS[this.parse(s).getDay()]; }
  short(d: Date) { return `${d.getDate()} ${MON[d.getMonth()]}`; }
  qty(n: number, u: string) {
    const amount = String(Math.round(n * 10) / 10).replace('.', ',');
    return u ? `${amount} ${u}` : amount;
  }
  uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  toggle(arr: string[], v: string) { return arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]; }
  private savedState(): Record<string, unknown> {
    const state: Record<string, unknown> = {};
    SAVED.forEach(key => { state[key] = this[key]; });
    return state;
  }
  save() {
    const state = this.savedState();
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (error) { console.error('Could not cache local app state:', error); }
    if (!this.persistenceReady) return;
    this.persistenceQueue = this.persistenceQueue
      .catch(() => undefined)
      .then(() => AppStateApiService.save(this.userId, state))
      .then(() => { this.persistenceError = ''; })
      .catch(error => {
        this.persistenceError = error instanceof Error
          ? error.message
          : 'No se pudieron guardar los datos en SQLite.';
        console.error('Could not save app state to SQLite:', error);
      });
  }
  retryPersistence() {
    if (!this.persistenceReady) {
      void this.initializePersistence();
      return;
    }
    this.persistenceError = '';
    this.persistenceQueue = this.persistenceQueue
      .catch(() => undefined)
      .then(() => AppStateApiService.save(this.userId, this.savedState()))
      .then(() => { this.persistenceError = ''; })
      .catch(error => {
        this.persistenceError = error instanceof Error
          ? error.message
          : 'No se pudieron guardar los datos en SQLite.';
        console.error('Could not retry SQLite persistence:', error);
      });
  }
  toast(t: string) { this.toastMsg = t; clearTimeout(this.toastT); this.toastT = setTimeout(() => this.toastMsg = '', 1800); }
  moodName(r: Recipe) { return (this.MOODS.find(m => r.moods.includes(m[0]) && this.moods.includes(m[0])) || this.MOODS.find(m => r.moods.includes(m[0])))?.[1] || 'Receta Spoonacular'; }
  groupName() { return this.GROUPS.find(g => g[0] === this.group)![1].split(' ')[0]; }
  normalize(v: string) { return (v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
  recipeSearchMatches(recipe: Recipe, query: string) {
    if (!query.trim()) return true;
    const text = `${recipe.name} ${recipe.id}`.toLowerCase();
    return this.normalize(text).includes(this.normalize(query));
  }
  recipeImage(id: string) {
    if (RMAP[id]?.image) return RMAP[id].image!;
    return '/assets/kitchen.svg';
  }
  recipeName(id: string) {
    return RMAP[id]?.translated ? RMAP[id].name : 'Receta en español';
  }
  filteredRecipes() {
    return this.externalRecipes.filter(r => this.recipeSearchMatches(r, this.recipeSearch));
  }
  private markRecipesShown(recipes: Recipe[]) {
    const shownIds = new Set(recipes.map(recipe => recipe.id));
    this.recentlyShownRecipeIds = [
      ...this.recentlyShownRecipeIds.filter(id => !shownIds.has(id)),
      ...shownIds
    ].slice(-60);
  }

  // ----- Navegación -----
  go(view: string, dir = 'fwd') {
    this.view = view; this.dir = dir; this.navKey++; this.menu = false; this.recipeSearch = ''; this.save();
  }
  back() {
    if (this.view === 'onb') { this.step--; this.dir = 'bwd'; this.navKey++; this.save(); }
    else if (this.view === 'res') { this.step = 5; this.go('onb', 'bwd'); }
    else if (this.view === 'plan') this.go('res', 'bwd'); else this.go('plan', 'bwd');
  }
  get okNext() { return [!!this.store, true, true, this.moods.length > 0, true, this.appl.length > 0][this.step]; }
  next() { if (this.step < 5) { this.step++; this.dir = 'fwd'; this.navKey++; this.save(); } else void this.generatePlan(); }

  // ----- Onboarding -----
  pickStore(k: string) { this.store = k; this.save(); }
  changePeople(n: number) {
    this.people = Math.min(10, Math.max(1, this.people + n));
    this.enforceBudget();
  }
  setBudget(v: string) {
    this.budget = +v;
    this.enforceBudget();
  }
  pickMood(k: string) { if (!this.moods.includes(k) && this.moods.length >= 3) return this.toast('Elige hasta 3'); this.moods = this.toggle(this.moods, k); this.save(); }
  pickDiet(k: string) { this.diets = this.toggle(this.diets, k); this.save(); }
  pickAppl(k: string) { this.appl = this.toggle(this.appl, k); this.save(); }

  // ----- Plan (lunes a viernes de esta semana) -----
  planCost() { return this.plan.reduce((t, e) => t + RMAP[e.id].cost * this.people, 0); }
  remainingBudget() { return Math.max(0, this.budget - this.planCost()); }
  sortedPlan() { return [...this.plan].sort((a, b) => a.date < b.date ? -1 : 1); }
  private recipeMatchesPreferences(recipe: Recipe) {
    return (!this.moods.length || this.moods.some(mood => recipe.moods.includes(mood))) &&
      recipe.needs.every(appliance => this.appl.includes(appliance));
  }
  private enforceBudget() {
    this.planMayExceedBudget = this.planCost() > this.budget;
    this.save();
    if (this.planMayExceedBudget) this.toast('El coste estimado de los cinco platillos supera tu presupuesto');
  }
  async generatePlan() {
    this.planError = '';
    this.planNotice = '';
    this.go('load');
    try {
      const response = await NutritionApiService.searchRecipes('', {
        diets: this.diets,
        moods: this.moods,
        appliances: this.appl,
        people: this.people,
        budget: this.budget,
        cachedRecipes: Object.values(this.apiRecipes),
        recentlyShownIds: this.recentlyShownRecipeIds
      }, 5);
      const selected = response.results.slice(0, 5);
      if (selected.length !== 5) {
        throw new Error(`Spoonacular no entregó cinco recetas y solo hay ${selected.length} receta(s) reales de Spoonacular guardadas en este navegador. Espera al reinicio de la cuota o busca más recetas cuando el servicio vuelva a estar disponible.`);
      }

      this.markRecipesShown(selected);
      selected.forEach(recipe => {
        RMAP[recipe.id] = recipe;
        this.apiRecipes[recipe.id] = recipe;
      });
      const monday = this.weekStart(0);
      this.plan = selected.map((recipe, index) => ({
        u: this.uid(),
        id: recipe.id,
        date: this.iso(this.addDays(monday, index + 1))
      }));
      const planCost = selected.reduce((total, recipe) => total + recipe.cost * this.people, 0);
      this.planMayExceedBudget = planCost > this.budget;
      this.checked = {};
      if (response.source === 'cached') {
        this.planNotice = response.fallbackReason
          ? 'Spoonacular no completó la búsqueda; usamos recetas guardadas previamente.'
          : 'Usamos recetas guardadas previamente para dar más variedad.';
      } else if (response.source === 'mixed') {
        this.planNotice = response.fallbackReason
          ? 'Completamos con recetas guardadas las que faltaban.'
          : 'Combinamos resultados actuales y recetas guardadas para dar más variedad.';
      }
      if (response.fallbackReason) {
        this.planNotice = [
          this.planNotice,
          `Detalle: ${response.fallbackReason}`
        ].filter(Boolean).join(' ');
      }
      if (this.planMayExceedBudget) {
        this.planNotice = [this.planNotice, 'Para mostrar los cinco platillos, el coste estimado rebasa el presupuesto.']
          .filter(Boolean)
          .join(' ');
      }
      if (selected.some(recipe => !this.recipeMatchesPreferences(recipe))) {
        this.planNotice = [this.planNotice, 'No todas las recetas cumplen tus filtros; elegimos las opciones más cercanas.']
          .filter(Boolean)
          .join(' ');
      }
      this.checked = {};
      this.wk = 0;
    } catch (error) {
      this.planError = error instanceof Error ? error.message : 'No se pudo generar el plan desde Spoonacular.';
      this.toast('No se pudo generar el plan desde la API');
    } finally {
      this.save();
      this.go('res');
    }
  }
  openRegen() { this.sheet = 'regen'; }
  doRegen() { this.sheet = null; void this.generatePlan(); }
  savePlan() { this.toast('Plan guardado'); this.go('plan'); }

  // ----- Planificador -----
  weekDays() { const ws = this.weekStart(this.wk); return Array.from({ length: 7 }, (_, i) => { const d = this.addDays(ws, i); return { name: DAYS[i], num: d.getDate(), ds: this.iso(d) }; }); }
  weekRange() { const ws = this.weekStart(this.wk); return `${this.short(ws)} – ${this.short(this.addDays(ws, 6))}`; }
  entries(ds: string) { return this.plan.filter(e => e.date === ds); }
  moveWeek(n: number) { this.wk += n; this.save(); }
  clearDay(ds: string) { this.plan = this.plan.filter(e => e.date !== ds); this.save(); }
  removeEntry(u: string) { this.plan = this.plan.filter(e => e.u !== u); this.save(); }
  openAdd(ds: string) {
    this.sheetDate = ds;
    this.recipeSearch = '';
    this.externalRecipes = [];
    this.externalSource = null;
    this.externalError = '';
    this.sheet = 'add';
  }
  async searchExternalRecipes() {
    const query = this.recipeSearch.trim();
    if (!query) {
      this.externalRecipes = [];
      this.externalSource = null;
      this.externalError = '';
      return this.toast('Escribe una receta para buscar en Spoonacular');
    }

    this.isLoadingExternal = true;
    this.externalError = '';
    this.externalSource = null;
    this.externalRecipes = [];
    try {
      const response = await NutritionApiService.searchRecipes(query, {
        diets: this.diets,
        moods: this.moods,
        appliances: this.appl,
        people: this.people,
        budget: this.remainingBudget(),
        cachedRecipes: Object.values(this.apiRecipes),
        recentlyShownIds: this.recentlyShownRecipeIds
      }, 10);
      this.externalRecipes = response.results
        .filter(recipe => this.recipeMatchesPreferences(recipe));
      response.results.forEach(recipe => {
        RMAP[recipe.id] = recipe;
        if (/^api-\d+$/.test(recipe.id)) this.apiRecipes[recipe.id] = recipe;
      });
      this.externalSource = response.source;
      this.markRecipesShown(this.externalRecipes);
      this.save();
      this.toast(this.externalRecipes.length
        ? response.source === 'spoonacular' ? 'Recetas de Spoonacular cargadas' : 'Recetas de Spoonacular cargadas desde la caché'
        : 'No hay recetas que quepan en el presupuesto disponible');
    } catch (error) {
      this.externalError = error instanceof Error ? error.message : 'No se pudieron cargar recetas de Spoonacular.';
    } finally {
      this.isLoadingExternal = false;
    }
  }
  async openRecipe(id: string) {
    this.recipeDetailId = id;
    this.recipeError = '';
    this.sheet = 'recipe';
    const cached = RMAP[id];
    if (cached?.translated && cached.costEstimateVersion === 2) return;

    this.isLoadingRecipe = true;
    try {
      const recipe = await NutritionApiService.getRecipe(id);
      RMAP[id] = recipe;
      this.apiRecipes[id] = recipe;
      this.save();
    } catch (error) {
      this.recipeError = error instanceof Error ? error.message : 'No se pudo cargar la receta en español.';
    } finally {
      this.isLoadingRecipe = false;
    }
  }
  private async translateSavedPlanRecipes() {
    const ids = [...new Set(this.plan.map(entry => entry.id))]
      .filter(id => !RMAP[id]?.translated || RMAP[id].costEstimateVersion !== 2);
    if (!ids.length) return;

    this.isLoadingSavedRecipes = true;
    const results = await Promise.all(ids.map(async id => {
      try {
        const recipe = await NutritionApiService.getRecipe(id);
        RMAP[id] = recipe;
        this.apiRecipes[id] = recipe;
        return '';
      } catch (error) {
        return error instanceof Error ? error.message : 'No se pudieron traducir algunos platillos al español.';
      }
    }));
    this.savedRecipeError = results.find(Boolean) || '';
    this.isLoadingSavedRecipes = false;
    this.save();
  }
  addRecipe(id: string) {
    const recipe = RMAP[id];
    if (!recipe || !this.recipeMatchesPreferences(recipe) || recipe.cost * this.people > this.remainingBudget()) {
      this.toast('Este platillo no cabe en el presupuesto disponible o no cumple tus filtros');
      return;
    }
    this.apiRecipes[id] = recipe;
    this.plan.push({ u: this.uid(), id, date: this.sheetDate });
    this.sheet = null;
    this.save();
    this.toast('Receta añadida; el plan sigue dentro del presupuesto');
  }
  addExternalRecipe(id: string) {
    const recipe = RMAP[id];
    if (!recipe || !this.recipeMatchesPreferences(recipe) || recipe.cost * this.people > this.remainingBudget()) {
      this.toast('Este platillo no cabe en el presupuesto disponible o no cumple tus filtros');
      return;
    }
    this.apiRecipes[id] = recipe;
    this.plan.push({ u: this.uid(), id, date: this.apiTargetDate });
    this.save();
    this.toast(`Receta añadida al ${this.dayLabel(this.apiTargetDate)}`);
  }

  // ----- Lista de la compra -----
  shopData() {
    const items = this.sortedPlan().flatMap(e => {
      const recipe = RMAP[e.id];
      if (!recipe?.translated) return [];
      return recipe.ings.map((g, i) =>
        ({ k: e.u + '-' + i, name: g[0], qty: this.qty(g[1] * this.people, g[2]), aisle: AISLES[g[3]], day: this.dayLabel(e.date), recipe: recipe.name }));
    });
    const ex = this.extras.map(x => ({ k: x.k, name: x.name, qty: '', aisle: 'Otros', day: 'Añadidos', recipe: 'Añadidos' }));
    return { items, ex, all: items.concat(ex) };
  }
  doneCount() { return this.shopData().all.filter(i => this.checked[i.k]).length; }
  planRange() { const p = this.sortedPlan(); return p.length ? `${this.short(this.parse(p[0].date))} – ${this.short(this.parse(p[p.length - 1].date))}` : ''; }
  groups(): [string, any[]][] {
    const { items, ex, all } = this.shopData(), g = this.group, out: Record<string, any[]> = {};
    let list = [...all];
    if (g === 'reciente') list = [...ex.slice().reverse(), ...items.slice().reverse()];
    if (g === 'az') list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    list.forEach(i => { const k = ({ dia: i.day, reciente: 'Añadido recientemente', az: 'A – Z', receta: i.recipe, pasillo: i.aisle } as any)[g]; (out[k] = out[k] || []).push(i); });
    return Object.entries(out);
  }
  doneIn(arr: any[]) { return arr.filter(i => this.checked[i.k]).length; }
  check(k: string) { this.checked[k] = !this.checked[k]; this.save(); }
  setGroup(g: string) { this.group = g; this.menu = false; this.save(); }
  openItem() { this.sheet = 'item'; }
  saveItem(v: string) { v = v.trim(); if (!v) return; this.extras.push({ k: 'x' + this.uid(), name: v }); this.sheet = null; this.save(); }
  share() {
    const txt = 'Lista de la compra\n' + this.shopData().all.map(i => `${this.checked[i.k] ? '[x]' : '[ ]'} ${i.name} ${i.qty}`).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => this.toast('Lista copiada'), () => this.toast('No se pudo copiar'));
  }
}
