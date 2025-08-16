// ===== Core helpers =====
const q  = (sel, el=document) => el.querySelector(sel);
const qa = (sel, el=document) => [...el.querySelectorAll(sel)];
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const todayISO = () => new Date().toISOString().slice(0,10);
const uuid = (p='id') => `${p}_${Math.random().toString(36).slice(2)}_${Date.now()}`;
const addDays = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); };

// ===== Supabase auth bootstrap (REAL) =====
const SUPABASE_URL =
  window.NEXT_PUBLIC_SUPABASE_URL ||
  localStorage.getItem('NEXT_PUBLIC_SUPABASE_URL');

const SUPABASE_ANON_KEY =
  window.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  localStorage.getItem('NEXT_PUBLIC_SUPABASE_ANON_KEY');

let supa = null;
function ensureSupa() {
  if (!supa && window.supabase && SUPABASE_URL && SUPABASE_ANON_KEY) {
    supa = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return supa;
}

function showAuthedUI(user){
  const area = q('#authArea');
  if (!area) return;
  const anon = area.querySelector('.anon');
  const authed = area.querySelector('.authed');
  if (user) {
    area.querySelector('#userEmail')?.replaceChildren(document.createTextNode(user.email || ''));
    authed?.classList.remove('hidden');
    anon?.classList.add('hidden');
  } else {
    authed?.classList.add('hidden');
    anon?.classList.remove('hidden');
  }
}

async function doSignIn(){
  if (!ensureSupa()) return alert('Supabase env not set.');
  const email = q('#authEmail')?.value?.trim();
  const password = q('#authPass')?.value;
  if (!email || !password) return alert('Enter email and password');
  const { data, error } = await supa.auth.signInWithPassword({ email, password });
  if (error) return alert(error.message);
  showAuthedUI(data.user);
}

async function doSignUp(){
  if (!ensureSupa()) return alert('Supabase env not set.');
  const email = q('#authEmail')?.value?.trim();
  const password = q('#authPass')?.value;
  if (!email || !password) return alert('Enter email and password');
  const { data, error } = await supa.auth.signUp({ email, password });
  if (error) return alert(error.message);
  alert('Check your email to confirm your account, then sign in.');
}

async function doSignOut(){
  if (!ensureSupa()) return;
  await supa.auth.signOut();
  showAuthedUI(null);
}

// Recover session on load
window.addEventListener('load', async () => {
  if (!ensureSupa()) return;
  const { data: { user } } = await supa.auth.getUser();
  showAuthedUI(user || null);
});

// ===== IndexedDB (photos & check-ins) =====
const DB_NAME = 'pump_pilot';
const DB_VER  = 1;
let dbPromise = null;

function openDB(){
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject)=>{
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('photos')){
        db.createObjectStore('photos', { keyPath: 'id' }); // {id, blob, poseId, type}
      }
      if (!db.objectStoreNames.contains('checkins')){
        db.createObjectStore('checkins', { keyPath: 'id' }); // {id, date, dayName, intensity, bw, fasted:[{poseId, photoId}], pump:[...]}
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
  return dbPromise;
}
async function put(store, val){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(store,'readwrite');
    tx.objectStore(store).put(val);
    tx.oncomplete = () => resolve(val.id);
    tx.onerror    = () => reject(tx.error);
  });
}
async function getAll(store){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(store,'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error);
  });
}
async function getById(store, id){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(store,'readonly');
    const req = tx.objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror   = () => reject(req.error);
  });
}
async function del(store, id){
  const db = await openDB();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(store,'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror    = () => reject(tx.error);
  });
}

// Image helpers
function fileToImage(file){
  return new Promise((res, rej)=>{
    const fr = new FileReader();
    fr.onload = () => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = fr.result; };
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
}
function imgToCanvas(img, max = 1600){
  const r = img.naturalWidth / img.naturalHeight;
  let w = img.naturalWidth, h = img.naturalHeight;
  if (w > h && w > max){ w = max; h = Math.round(w / r); }
  else if (h >= w && h > max){ h = max; w = Math.round(h * r); }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d'); cx.drawImage(img, 0, 0, w, h);
  return c;
}
async function compressToBlob(file, quality=0.85){
  const img = await fileToImage(file);
  const canvas = imgToCanvas(img, 1600);
  return new Promise(resolve => canvas.toBlob(b=>resolve(b), 'image/jpeg', quality));
}
async function storePhoto(file, poseId, type){ // type: 'fasted' | 'pump'
  const blob = await compressToBlob(file);
  const id = uuid('ph');
  await put('photos', { id, blob, poseId, type });
  return id;
}
async function photoUrl(photoId){
  const rec = await getById('photos', photoId);
  if (!rec) return null;
  return URL.createObjectURL(rec.blob);
}

// ===== Data stores =====
let bodyweights = load('pp_bodyweights', []); // [{date, weight}]
let sessions    = load('pp_sessions', []);    // {date, dayName, movements:...}
let mesoDays    = load('pp_meso_days_v2', [
  { name:'Push A', exercises:['barbell-bench-press','incline-dumbbell-press','lateral-raise','triceps-pushdown'] },
  { name:'Back + Hinge', exercises:['romanian-deadlift','lat-pulldown','seated-cable-row','barbell-row'] },
  { name:'Legs B', exercises:['hack-squat','seated-leg-curl','leg-press','seated-calf-raise'] },
]);

// Per-day plan
let plansByDate = load('pp_plans', {});

// Macro defaults
const MACRO_DEFAULTS = {
  low:    { protein:180, carbs:220, fat:60 },
  medium: { protein:180, carbs:280, fat:60 },
  high:   { protein:180, carbs:340, fat:60 }
};
const macroCals = (m) => Math.round(4*(+m.protein||0) + 4*(+m.carbs||0) + 9*(+m.fat||0));

function getPlan(date){
  const base = plansByDate[date];
  if (base) return base;
  const def = { dayName:'', intensity:'medium', macros:{ profile:'medium', ...MACRO_DEFAULTS.medium } };
  plansByDate[date] = def;
  save('pp_plans', plansByDate);
  return def;
}
function setPlan(date, patch){
  const curr = getPlan(date);
  plansByDate[date] = { ...curr, ...patch, macros: patch.macros ? { ...curr.macros, ...patch.macros } : curr.macros };
  save('pp_plans', plansByDate);
}

// ===== Navigation & common UI =====
function setView(view){
  localStorage.setItem('pp_view', view);
  qa('.rail-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
  qa('.view').forEach(v => v.classList.toggle('hidden', v.id.replace('view-','') !== view));
}
function initNav(){
  qa('.rail-btn').forEach(btn => btn.addEventListener('click', () => setView(btn.dataset.view)));
  setView(localStorage.getItem('pp_view') || 'dashboard');
}

// ===== Today’s Plan =====
let planDate = todayISO();

function renderPlanDateControls(){
  q('#planDate').value = planDate;
}
function shiftPlanDate(delta){
  planDate = addDays(planDate, delta);
  renderPlanDateControls();
  renderPlanForDate();
}

function renderPlanDayOptions(){
  const opts = mesoDays.map((d,i)=>`<option value="${d.name}">${d.name}</option>`).join('');
  q('#planDaySelect').innerHTML = `<option value="">(None)</option>` + opts;
}

async function renderPlanPhotos(date){
  const fastWrap = q('#planPhotosFasted'); const pumpWrap = q('#planPhotosPump');
  fastWrap.innerHTML=''; pumpWrap.innerHTML='';
  const all = await getAll('checkins');
  const rec = all.find(x => x.date === date);
  if (!rec){ fastWrap.innerHTML='<div class="muted">No photos.</div>'; pumpWrap.innerHTML='<div class="muted">No photos.</div>'; return; }

  const addThumbs = async (arr, wrap) => {
    if (!arr?.length){ wrap.innerHTML='<div class="muted">—</div>'; return; }
    for (const p of arr){
      const div = document.createElement('div'); div.className='thumb';
      const img = document.createElement('img'); div.appendChild(img);
      wrap.appendChild(div);
      const url = await photoUrl(p.photoId); img.src = url || '';
      img.addEventListener('click', ()=> openLightbox(p.photoId));
    }
  };

  await addThumbs(rec.fasted, fastWrap);
  await addThumbs(rec.pump,   pumpWrap);

  if (rec.bw){ q('#planBW').textContent = rec.bw; }
}

function paintMacroChips(profile){
  qa('#macroChips .chip').forEach(c => c.classList.toggle('active', c.dataset.macro === profile));
}
function macroLine(m){ return `P${m.protein} • C${m.carbs} • F${m.fat}`; }

function renderCalBar(profile, macros){
  const highCals = macroCals(MACRO_DEFAULTS.high);
  const cals = macroCals(macros);
  const pct  = Math.max(0, Math.min(100, Math.round((cals / highCals) * 100)));
  q('#calFill').style.width = pct + '%';
  q('#calLabel').textContent = `${cals.toLocaleString()} kcal`;
}

async function renderPlanForDate(){
  const plan = getPlan(planDate);

  renderPlanDayOptions();
  q('#planDaySelect').value = plan.dayName || '';
  q('#planWorkout').textContent = plan.dayName || '—';

  qa('[data-intensity]').forEach(x => x.classList.toggle('chip--active', x.dataset.intensity === plan.intensity));

  paintMacroChips(plan.macros.profile);
  q('#planMacros').textContent = macroLine(plan.macros);
  renderCalBar(plan.macros.profile, plan.macros);

  const match = bodyweights.find(b => b.date === planDate);
  if (match) q('#planBW').textContent = match.weight;
  else if (bodyweights.length){
    const latest = [...bodyweights].sort((a,b)=>b.date.localeCompare(a.date))[0];
    q('#planBW').textContent = latest.weight;
  } else q('#planBW').textContent = '—';

  await renderPlanPhotos(planDate);
}

function initPlan(){
  planDate = todayISO();
  q('#planDate').value = planDate;
  q('#planDate').addEventListener('change', e => { planDate = e.target.value || todayISO(); renderPlanForDate(); });
  q('#planPrev').addEventListener('click', ()=> shiftPlanDate(-1));
  q('#planNext').addEventListener('click', ()=> shiftPlanDate(+1));
  q('#planToday').addEventListener('click', ()=> { planDate = todayISO(); renderPlanDateControls(); renderPlanForDate(); });

  qa('[data-intensity]').forEach(c => {
    c.addEventListener('click', () => {
      const plan = getPlan(planDate);
      qa('[data-intensity]').forEach(x => x.classList.remove('chip--active'));
      c.classList.add('chip--active');
      setPlan(planDate, { intensity: c.dataset.intensity });
    });
  });

  qa('#macroChips .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      const profile = ch.dataset.macro;
      qa('#macroChips .chip').forEach(x => x.classList.remove('active'));
      ch.classList.add('active');
      const def = MACRO_DEFAULTS[profile];
      setPlan(planDate, { macros:{ profile, ...def } });
      q('#planMacros').textContent = macroLine(getPlan(planDate).macros);
      renderCalBar(profile, getPlan(planDate).macros);
    });
  });

  q('#planDaySelect').addEventListener('change', e=>{
    setPlan(planDate, { dayName: e.target.value || '' });
    q('#planWorkout').textContent = e.target.value || '—';
  });

  q('#btnStartWorkout').addEventListener('click', ()=>{
    const dname = getPlan(planDate).dayName;
    setView('training');
    if (dname){
      const idx = mesoDays.findIndex(x => x.name === dname);
      if (idx >= 0){
        q('#sessDay').value = String(idx);
        loadFromSelectedDayToSession();
      }
    }
  });

  q('#btnAddBW').addEventListener('click', () => {
    const bw = prompt(`Enter bodyweight for ${planDate}:`);
    if (!bw) return;
    const entry = { date: planDate, weight: parseFloat(bw) };
    bodyweights = bodyweights.filter(b => b.date !== entry.date).concat([entry]).sort((a,b)=>a.date.localeCompare(b.date));
    save('pp_bodyweights', bodyweights);
    q('#planBW').textContent = entry.weight;
    drawBWCharts();
  });

  q('#btnLogMeal').addEventListener('click', ()=> alert('Log meal… (stub)'));
  q('#btnGoCheckins').addEventListener('click', ()=> setView('checkins'));

  q('#btnEditMacros').addEventListener('click', ()=>{
    localStorage.setItem('pp_nutri_edit_date', planDate);
    setView('nutrition');
    loadNutritionEditor();
  });

  if (q('#todayDate')) q('#todayDate').value = todayISO();
  q('#btnStartLog')?.addEventListener('click', () => setView('training'));

  renderPlanForDate();
}

// ===== Exercises catalog =====
const EXERCISES = [
  { id:'barbell-bench-press', name:'Barbell Bench Press', equip:'barbell', muscles:['chest','triceps','front delts'], video:'https://www.youtube.com/embed/gRVjAtPip0Y', cues:['Scaps set','Touch lower chest','Drive feet'] },
  { id:'incline-barbell-bench', name:'Incline Barbell Bench', equip:'barbell', muscles:['upper chest','triceps'], video:'https://www.youtube.com/embed/SELa3jE6UAI', cues:['Touch high chest','Elbows ~45°','Control negative'] },
  { id:'barbell-row', name:'Barbell Row', equip:'barbell', muscles:['back','lats','rear delts'], video:'https://www.youtube.com/embed/vT2GjY_Umpw', cues:['Hinge 45°','Row to ribs','Bar close'] },
  { id:'romanian-deadlift', name:'Romanian Deadlift', equip:'barbell', muscles:['hamstrings','glutes','back'], video:'https://www.youtube.com/embed/2SHsk9AzdjA', cues:['Hips back','Lats tight','Stretch then drive'] },
  { id:'back-squat', name:'Barbell Back Squat', equip:'barbell', muscles:['quads','glutes'], video:'https://www.youtube.com/embed/ultWZbUMPL8', cues:['Brace','Knees over toes','Mid-foot pressure'] },
  { id:'t-bar-row', name:'T-Bar Row', equip:'barbell', muscles:['back','lats'], video:'https://www.youtube.com/embed/1I2CSO8ZVxE', cues:['Hinge','Row to belly','Squeeze 1s'] },
  { id:'smith-squat', name:'Smith Squat', equip:'smith', muscles:['quads','glutes'], video:'https://www.youtube.com/embed/zK3Ck7cAAuQ', cues:['Feet slightly forward','Control depth','Drive evenly'] },
  { id:'smith-incline-press', name:'Smith Incline Press', equip:'smith', muscles:['upper chest','triceps'], video:'https://www.youtube.com/embed/ILB4a6R5yoo', cues:['Elbows tucked','Touch upper chest','Pause then drive'] },

  { id:'incline-dumbbell-press', name:'Incline DB Press', equip:'dumbbell', muscles:['upper chest','triceps'], video:'https://www.youtube.com/embed/8iPEnn-ltC8', cues:['Slight tuck','Elbows 30–45°','Squeeze top'] },
  { id:'dumbbell-bench-press', name:'DB Bench Press', equip:'dumbbell', muscles:['chest','triceps'], video:'https://www.youtube.com/embed/IODxDxX7oi4', cues:['Set shoulders','Touch softly','Press back/up'] },
  { id:'dumbbell-row', name:'DB Row', equip:'dumbbell', muscles:['lats','back'], video:'https://www.youtube.com/embed/pYcpY20QaE8', cues:['Row to hip','Pause squeeze','Control return'] },
  { id:'hammer-curl', name:'DB Hammer Curl', equip:'dumbbell', muscles:['biceps','brachialis'], video:'https://www.youtube.com/embed/zC3nLlEvin4', cues:['Elbows pinned','Neutral grip','Control down'] },
  { id:'rear-delt-raise', name:'DB Rear Delt Raise', equip:'dumbbell', muscles:['rear delts'], video:'https://www.youtube.com/embed/0G2_XV7slIg', cues:['Hinge','Lead with elbows','Small ROM ok'] },
  { id:'lateral-raise', name:'Lateral Raise', equip:'dumbbell', muscles:['shoulders'], video:'https://www.youtube.com/embed/3VcKaXpzqRo', cues:['Thumbs slightly down','To shoulder height','Soft bend'] },
  { id:'db-incline-curl', name:'DB Incline Curl', equip:'dumbbell', muscles:['biceps'], video:'https://www.youtube.com/embed/soxrZlIl35U', cues:['Arms behind torso','Full stretch','Control up'] },

  { id:'machine-chest-press', name:'Machine Chest Press', equip:'machine', muscles:['chest','triceps'], video:'https://www.youtube.com/embed/wO2o2oZGeXo', cues:['Seat height mid-chest','Scaps set','Squeeze midline'] },
  { id:'hs-incline-press', name:'Hammer Strength Incline Press', equip:'hammer', muscles:['upper chest','triceps'], video:'https://www.youtube.com/embed/2P6hQfC73fU', cues:['Elbows slightly tucked','Smooth press','Pause near lockout'] },
  { id:'hs-high-row', name:'Hammer Strength High Row', equip:'hammer', muscles:['lats','upper back'], video:'https://www.youtube.com/embed/OUh6gWQbC9Y', cues:['Chest tall','Drive elbows low','Full stretch'] },
  { id:'machine-row', name:'Machine Row', equip:'machine', muscles:['back','lats'], video:'https://www.youtube.com/embed/6TSP1TRMUzs', cues:['Neutral spine','Row to mid ribs','Control return'] },
  { id:'leg-press', name:'Leg Press', equip:'machine', muscles:['quads','glutes'], video:'https://www.youtube.com/embed/IZxyjW7MPJQ', cues:['Foot mid-plate','Control depth','Even drive'] },
  { id:'hack-squat', name:'Hack Squat', equip:'machine', muscles:['quads','glutes'], video:'https://www.youtube.com/embed/fx8ZQDcUP5k', cues:['Back flat','Knees forward','Full ROM'] },
  { id:'pendulum-squat', name:'Pendulum Squat', equip:'machine', muscles:['quads','glutes'], video:'https://www.youtube.com/embed/5nBsgYbRrYk', cues:['Heels down','Deep ROM','Drive up hard'] },
  { id:'seated-leg-curl', name:'Seated Leg Curl', equip:'machine', muscles:['hamstrings'], video:'https://www.youtube.com/embed/Ov3Zf2VhQpw', cues:['Pad above heel','Hips glued','Pause squeeze'] },
  { id:'leg-extension', name:'Leg Extension', equip:'machine', muscles:['quads'], video:'https://www.youtube.com/embed/YyvSfVjQeL0', cues:['Pad above ankle','Squeeze top','Slow negative'] },
  { id:'pec-deck', name:'Pec Deck Fly', equip:'machine', muscles:['chest'], video:'https://www.youtube.com/embed/5EqFJYJ9wEA', cues:['Scaps set','Hug the tree','Control stretch'] },
  { id:'rear-delt-fly-machine', name:'Rear Delt Fly (Machine)', equip:'machine', muscles:['rear delts'], video:'https://www.youtube.com/embed/eaRQF-7hhmo', cues:['Elbows high','Open arms','No shrug'] },
  { id:'adductor', name:'Hip Adductor', equip:'machine', muscles:['adductors'], video:'https://www.youtube.com/embed/7i6w7YxI1LQ', cues:['Slow squeeze','Pause inside','Control out'] },
  { id:'seated-calf-raise', name:'Seated Calf Raise', equip:'machine', muscles:['calves'], video:'https://www.youtube.com/embed/3Zk07kV3Zyo', cues:['Full stretch','Pause top','Controlled tempo'] },
  { id:'machine-shoulder-press', name:'Machine Shoulder Press', equip:'machine', muscles:['shoulders','triceps'], video:'https://www.youtube.com/embed/B-aVuyhvLHU', cues:['Seat low','Press up/back','Don’t shrug'] },

  { id:'lat-pulldown', name:'Lat Pulldown', equip:'cable', muscles:['lats','upper back','biceps'], video:'https://www.youtube.com/embed/CAwf7n6Luuc', cues:['Slight lean','Elbows to hips','Pause low'] },
  { id:'seated-cable-row', name:'Seated Cable Row', equip:'cable', muscles:['back','lats'], video:'https://www.youtube.com/embed/GZbfZ033f74', cues:['Torso tall','Row to belly','Control return'] },
  { id:'cable-fly', name:'Cable Fly', equip:'cable', muscles:['chest'], video:'https://www.youtube.com/embed/8QF3cQwZ6mI', cues:['Slight lean','Arc inwards','Squeeze midline'] },
  { id:'face-pull', name:'Face Pull', equip:'cable', muscles:['rear delts','upper back'], video:'https://www.youtube.com/embed/rep-qVOkqgk', cues:['Pull to eyes','Externally rotate','Ribs down'] },
  { id:'triceps-pushdown', name:'Triceps Pushdown', equip:'cable', muscles:['triceps'], video:'https://www.youtube.com/embed/2-LAMcpzODU', cues:['Elbows pinned','Lock out','Slow return'] },
  { id:'oh-cable-extension', name:'Overhead Cable Extension', equip:'cable', muscles:['triceps'], video:'https://www.youtube.com/embed/DP3g4S3qfCI', cues:['Elbows in','Stretch long head','Lockout gently'] },
  { id:'cable-lateral-raise', name:'Cable Lateral Raise', equip:'cable', muscles:['shoulders'], video:'https://www.youtube.com/embed/uYboZ4BvQ0U', cues:['Lead with elbow','Cross body start','Smooth arc'] },

  { id:'pull-up', name:'Pull-Up', equip:'bodyweight', muscles:['lats','upper back','biceps'], video:'https://www.youtube.com/embed/eGo4IYlbE5g', cues:['Dead hang start','Chest tall','Control down'] },
  { id:'push-up', name:'Push-Up', equip:'bodyweight', muscles:['chest','triceps'], video:'https://www.youtube.com/embed/IODxDxX7oi4', cues:['Line head-to-heel','Elbows ~45°','Touch sternum'] },
  { id:'kb-swing', name:'Kettlebell Swing', equip:'kettlebell', muscles:['glutes','hamstrings'], video:'https://www.youtube.com/embed/YSxOZ9jJ7jI', cues:['Hinge not squat','Snap hips','Tight lats'] },
  { id:'hip-thrust', name:'Hip Thrust', equip:'barbell', muscles:['glutes','hamstrings'], video:'https://www.youtube.com/embed/LM8XHLYJoYs', cues:['Ribs down','Drive heels','Full lockout'] },
];

const uniqueSorted = arr => [...new Set(arr)].sort((a,b)=>a.localeCompare(b));
const byId = id => EXERCISES.find(e => e.id === id);
const searchCatalog = (term, muscle, equip) =>
  EXERCISES.filter(ex => {
    const t = (term||'').trim().toLowerCase();
    const hitT = !t || ex.name.toLowerCase().includes(t) || (ex.cues||[]).some(c=>c.toLowerCase().includes(t));
    const hitM = !muscle || (ex.muscles||[]).includes(muscle);
    const hitE = !equip || ex.equip === equip;
    return hitT && hitM && hitE;
  });

// ===== Mesocycles UI =====
function renderMesoDaySelects(){
  const options = mesoDays.map((d,i)=>`<option value="${i}">${d.name}</option>`).join('');
  const sel = q('#mesoSelect'); if (sel) sel.innerHTML = options;
  const sessDay = q('#sessDay'); if (sessDay) sessDay.innerHTML = `<option value="">(Ad-hoc)</option>` + options;
  const ciDay = q('#ciDay'); if (ciDay) ciDay.innerHTML = `<option value="">(None)</option>` + options;
  const histDay = q('#histDayFilter'); if (histDay) histDay.innerHTML = `<option value="">All days</option>` + options;
}
function renderMesoList(){
  const list = q('#mesoList'); if (!list) return; list.innerHTML='';
  mesoDays.forEach((d, idx) => {
    const li = document.createElement('li'); li.className='day-item';
    const input = document.createElement('input'); input.className='day-name'; input.value=d.name;
    input.addEventListener('change', ()=>{ d.name = input.value.trim() || `Day ${idx+1}`; save('pp_meso_days_v2', mesoDays); renderMesoDaySelects(); renderPlanDayOptions(); });
    const actions = document.createElement('div'); actions.className='day-actions';
    const up = Object.assign(document.createElement('button'), {className:'icon', textContent:'▲', title:'Up'});
    up.addEventListener('click', ()=>{ if(idx>0){ [mesoDays[idx-1],mesoDays[idx]]=[mesoDays[idx],mesoDays[idx-1]]; save('pp_meso_days_v2', mesoDays); renderAllMeso(); renderPlanDayOptions(); }});
    const down = Object.assign(document.createElement('button'), {className:'icon', textContent:'▼', title:'Down'});
    down.addEventListener('click', ()=>{ if(idx<mesoDays.length-1){ [mesoDays[idx+1],mesoDays[idx]]=[mesoDays[idx],mesoDays[idx+1]]; save('pp_meso_days_v2', mesoDays); renderAllMeso(); renderPlanDayOptions(); }});
    const delBtn = Object.assign(document.createElement('button'), {className:'icon', textContent:'✕', title:'Delete'});
    delBtn.addEventListener('click', ()=>{ mesoDays.splice(idx,1); save('pp_meso_days_v2', mesoDays); renderAllMeso(); renderPlanDayOptions(); });
    actions.append(up,down,delBtn);
    li.append(input, actions);
    list.appendChild(li);
  });
}
function renderMesoDayExercises(){
  const sel = q('#mesoSelect'); if (!sel) return;
  const selIdx = parseInt(sel.value || '0',10) || 0;
  const wrap = q('#mesoDayExercises'); if (!wrap) return; wrap.innerHTML='';
  const day = mesoDays[selIdx]; if(!day) return;

  day.exercises.forEach((id, i) => {
    const ex = byId(id) || {name:id};
    const li = document.createElement('li'); li.className='day-item';
    const name = Object.assign(document.createElement('div'), {textContent: ex.name, style:'flex:1;font-weight:600'});
    const actions = document.createElement('div'); actions.className='day-actions';
    const up = Object.assign(document.createElement('button'), {className:'icon', textContent:'▲'});
    up.addEventListener('click', ()=>{ if(i>0){ [day.exercises[i-1],day.exercises[i]]=[day.exercises[i],day.exercises[i-1]]; save('pp_meso_days_v2', mesoDays); renderMesoDayExercises(); }});
    const down = Object.assign(document.createElement('button'), {className:'icon', textContent:'▼'});
    down.addEventListener('click', ()=>{ if(i<day.exercises.length-1){ [day.exercises[i+1],day.exercises[i]]=[day.exercises[i],day.exercises[i+1]]; save('pp_meso_days_v2', mesoDays); renderMesoDayExercises(); }});
    const delBtn = Object.assign(document.createElement('button'), {className:'icon', textContent:'✕'});
    delBtn.addEventListener('click', ()=>{ day.exercises.splice(i,1); save('pp_meso_days_v2', mesoDays); renderMesoDayExercises(); });
    actions.append(up,down,delBtn);
    li.append(name, actions);
    wrap.appendChild(li);
  });
}
function populateMesoAddFilters(){
  const muscles = uniqueSorted(EXERCISES.flatMap(e=>e.muscles||[]));
  const equips  = uniqueSorted(EXERCISES.map(e=>e.equip));
  const mus = q('#mesoAddMuscle'); if (mus) mus.innerHTML = `<option value="">All muscles</option>` + muscles.map(m=>`<option value="${m}">${m}</option>`).join('');
  const eq  = q('#mesoAddEquip');  if (eq)  eq.innerHTML  = `<option value="">All equipment</option>` + equips.map(e=>`<option value="${e}">${e}</option>`).join('');
}
function addExerciseToSelectedDay(){
  const sel = q('#mesoSelect'); if (!sel) return;
  const selIdx = parseInt(sel.value || '0',10) || 0;
  const day = mesoDays[selIdx]; if(!day) return;
  const term = q('#mesoAddSearch').value || '';
  const muscle = q('#mesoAddMuscle').value; const equip = q('#mesoAddEquip').value;
  const matches = searchCatalog(term, muscle, equip);
  if (!matches.length) { alert('No exercise match. Adjust filters.'); return; }
  day.exercises.push(matches[0].id);
  save('pp_meso_days_v2', mesoDays);
  renderMesoDayExercises();
}
function renderAllMeso(){
  renderMesoList();
  renderMesoDaySelects();
  renderMesoDayExercises();
}
function initMeso(){
  populateMesoAddFilters();
  renderAllMeso();

  q('#mesoSelect')?.addEventListener('change', renderMesoDayExercises);
  q('#btnMesoAdd')?.addEventListener('click', ()=>{
    const val = q('#mesoNewDay').value.trim();
    if (!val) return;
    mesoDays.push({ name: val, exercises: [] });
    save('pp_meso_days_v2', mesoDays);
    q('#mesoNewDay').value='';
    renderAllMeso();
    renderPlanDayOptions();
  });
  q('#btnMesoClear')?.addEventListener('click', ()=>{
    if (confirm('Clear all custom day names?')){ mesoDays=[]; save('pp_meso_days_v2', mesoDays); renderAllMeso(); renderPlanDayOptions(); }
  });
  q('#btnMesoAddExercise')?.addEventListener('click', addExerciseToSelectedDay);
  q('#btnMesoLoadToTraining')?.addEventListener('click', ()=>{
    setView('training'); loadFromSelectedDayToSession();
  });
}

// ===== Exercises page =====
function populateExerciseFilters(){
  const muscles = uniqueSorted(EXERCISES.flatMap(e => e.muscles ?? []));
  const equips  = uniqueSorted(EXERCISES.map(e => e.equip));
  const em = q('#exMuscle'); if (em) em.innerHTML = `<option value="">All muscles</option>` + muscles.map(m=>`<option value="${m}">${m}</option>`).join('');
  const ee = q('#exEquip');  if (ee) ee.innerHTML  = `<option value="">All equipment</option>` + equips.map(x=>`<option value="${x}">${x}</option>`).join('');
}
function renderExerciseResults(){
  const term   = q('#exSearch').value;
  const muscle = q('#exMuscle').value;
  const equip  = q('#exEquip').value;

  const results = searchCatalog(term, muscle, equip);
  const wrap = q('#exResults'); wrap.innerHTML = '';

  if (!results.length){
    wrap.innerHTML = `<p class="muted">No matches. Try fewer filters.</p>`;
    q('#exDetail').innerHTML = 'Select an exercise to see cues and video.';
    q('#exDetail').classList.add('empty');
    return;
  }

  results.forEach(ex => {
    const card = document.createElement('div'); card.className = 'ex-card';
    card.innerHTML = `
      <div class="ex-name">${ex.name}</div>
      <div class="tags">
        ${(ex.muscles||[]).map(m=>`<span class="tag">${m}</span>`).join('')}
        <span class="tag muted">${ex.equip}</span>
      </div>
    `;
    card.addEventListener('click', () => showExerciseDetail(ex));
    wrap.appendChild(card);
  });
}
function showExerciseDetail(ex){
  const d = q('#exDetail');
  d.classList.remove('empty');
  d.innerHTML = `
    <h4>${ex.name}</h4>
    <div class="tags" style="margin-bottom:8px;">
      ${(ex.muscles||[]).map(m=>`<span class="tag">${m}</span>`).join('')}
      <span class="tag muted">${ex.equip}</span>
    </div>
    <div class="cue-list">
      <strong>Cues</strong>
      <ul>${(ex.cues||[]).map(c=>`<li>${c}</li>`).join('')}</ul>
    </div>
    <div class="video-embed" style="margin-top:10px;">
      <iframe src="${ex.video}" title="${ex.name} tutorial" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
    </div>
  `;
}
function initExercises(){
  populateExerciseFilters();
  ['#exSearch','#exMuscle','#exEquip'].forEach(sel => {
    q(sel).addEventListener('input', renderExerciseResults);
    q(sel).addEventListener('change', renderExerciseResults);
  });
  renderExerciseResults();
}

// ===== Training (session builder + timer) =====
let currentSession = null;

function blankMovement(exId){
  const ex = byId(exId);
  return {
    exId, name: ex ? ex.name : exId,
    sets: [{reps:'', weight:'', rir:'', done:false}],
    felt: 'OK',
    notes: ''
  };
}
function ensureSession(){
  if (!currentSession){
    currentSession = { date: todayISO(), dayName: '', movements: [] };
  }
}
function renderSessionHeader(){
  q('#sessDate').value = currentSession.date || todayISO();
  renderMesoDaySelects();
  const idx = mesoDays.findIndex(d => d.name === currentSession.dayName);
  q('#sessDay').value = idx >= 0 ? String(idx) : '';
}
function movementCardHTML(mov, idx){
  const setRows = mov.sets.map((s,i)=>`
    <tr class="${s.done ? 'set-done-row':''}">
      <td>${i+1}</td>
      <td><input data-k="reps" data-i="${idx}" data-s="${i}" value="${s.reps ?? ''}" placeholder="Reps"/></td>
      <td><input data-k="weight" data-i="${idx}" data-s="${i}" value="${s.weight ?? ''}" placeholder="Weight"/></td>
      <td><input data-k="rir" data-i="${idx}" data-s="${i}" value="${s.rir ?? ''}" placeholder="RIR"/></td>
      <td>
        ${s.done ? '<span class="set-done">Done</span>' : `<button class="icon" data-act="doneset" data-i="${idx}" data-s="${i}">✓</button>`}
        <button class="icon" data-act="delset" data-i="${idx}" data-s="${i}">✕</button>
      </td>
    </tr>
  `).join('');
  return `
    <div class="mov-card" data-i="${idx}">
      <div class="mov-head">
        <div class="mov-title">${mov.name}</div>
        <div class="mov-actions">
          <button class="icon" data-act="up" data-i="${idx}">▲</button>
          <button class="icon" data-act="down" data-i="${idx}">▼</button>
          <button class="icon" data-act="remove" data-i="${idx}">✕</button>
        </div>
      </div>

      <div class="mov-meta">
        <div><label>Felt</label>
          <select data-m="felt" data-i="${idx}">
            ${['Great','Good','OK','Tough','Pain'].map(f=>`<option ${mov.felt===f?'selected':''}>${f}</option>`).join('')}
          </select>
        </div>
        <div><label>+ Set</label>
          <button class="btn small" data-act="addset" data-i="${idx}">Add set</button>
        </div>
        <div><label>Add note</label>
          <button class="btn small" data-act="focusnote" data-i="${idx}">Write</button>
        </div>
      </div>

      <div class="mov-sets">
        <table class="set-table">
          <thead><tr><th>#</th><th>Reps</th><th>Weight</th><th>RIR</th><th></th></tr></thead>
          <tbody>${setRows}</tbody>
        </table>
      </div>

      <div class="mov-notes">
        <label>Notes</label>
        <textarea data-m="notes" data-i="${idx}" placeholder="Tempo, grip, cues, pain, etc.">${mov.notes||''}</textarea>
      </div>
    </div>
  `;
}
function renderSessionMovements(){
  const wrap = q('#sessionMovements');
  if (!currentSession.movements.length){
    wrap.innerHTML = `<div class="card inner"><p class="muted">Add exercises to begin logging.</p></div>`;
    return;
  }
  wrap.innerHTML = currentSession.movements.map((m,i)=>movementCardHTML(m,i)).join('');

  wrap.querySelectorAll('[data-act]').forEach(btn=>{
    const act = btn.dataset.act; const i = parseInt(btn.dataset.i,10);
    if (act==='up'){
      btn.addEventListener('click', ()=>{ if(i>0){ const arr=currentSession.movements; [arr[i-1],arr[i]]=[arr[i],arr[i-1]]; renderSessionMovements(); }});
    } else if (act==='down'){
      btn.addEventListener('click', ()=>{ const arr=currentSession.movements; if(i<arr.length-1){ [arr[i+1],arr[i]]=[arr[i],arr[i+1]]; renderSessionMovements(); }});
    } else if (act==='remove'){
      btn.addEventListener('click', ()=>{ currentSession.movements.splice(i,1); renderSessionMovements(); });
    } else if (act==='addset'){
      btn.addEventListener('click', ()=>{ currentSession.movements[i].sets.push({reps:'',weight:'',rir:'',done:false}); renderSessionMovements(); });
    } else if (act==='focusnote'){
      btn.addEventListener('click', ()=>{ const ta = q(`textarea[data-i="${i}"][data-m="notes"]`); ta?.focus(); });
    } else if (act==='delset'){
      const s = parseInt(btn.dataset.s,10);
      btn.addEventListener('click', ()=>{ currentSession.movements[i].sets.splice(s,1); renderSessionMovements(); });
    } else if (act==='doneset'){
      const s = parseInt(btn.dataset.s,10);
      btn.addEventListener('click', ()=>{ 
        currentSession.movements[i].sets[s].done = true; 
        renderSessionMovements(); 
        startTimer();
      });
    }
  });

  wrap.querySelectorAll('input[data-k]').forEach(inp=>{
    inp.addEventListener('input', ()=>{
      const i = parseInt(inp.dataset.i,10);
      const s = parseInt(inp.dataset.s,10);
      const k = inp.dataset.k;
      currentSession.movements[i].sets[s][k] = inp.value;
    });
  });

  wrap.querySelectorAll('[data-m="felt"]').forEach(sel=>{
    sel.addEventListener('change', ()=>{ const i=parseInt(sel.dataset.i,10); currentSession.movements[i].felt = sel.value; });
  });
  wrap.querySelectorAll('[data-m="notes"]').forEach(ta=>{
    ta.addEventListener('input', ()=>{ const i=parseInt(ta.dataset.i,10); currentSession.movements[i].notes = ta.value; });
  });
}
function loadFromSelectedDayToSession(){
  ensureSession();
  const dname = q('#sessDay').value ? mesoDays[parseInt(q('#sessDay').value,10)].name : (getPlan(planDate).dayName||'');
  if (dname){
    currentSession.dayName = dname;
    const day = mesoDays.find(d => d.name === dname);
    currentSession.movements = (day?.exercises||[]).map(id => blankMovement(id));
    renderSessionHeader(); renderSessionMovements();
  }
}
function initTraining(){
  ensureSession();
  currentSession.date = todayISO();
  renderSessionHeader();
  renderSessionMovements();

  q('#sessDate')?.addEventListener('change', e=> currentSession.date = e.target.value);
  q('#sessDay')?.addEventListener('change', e=>{
    const i = parseInt(e.target.value || '-1',10);
    currentSession.dayName = i>=0 && mesoDays[i] ? mesoDays[i].name : '';
  });

  q('#btnLoadFromDay')?.addEventListener('click', loadFromSelectedDayToSession);

  q('#btnAddMovement')?.addEventListener('click', ()=>{
    const name = prompt('Add exercise (type to search):');
    if (!name) return;
    const match = searchCatalog(name, '', '')[0];
    const exId = match ? match.id : name.toLowerCase().replace(/\s+/g,'-');
    currentSession.movements.push(blankMovement(exId));
    renderSessionMovements();
  });

  q('#btnSaveSession')?.addEventListener('click', ()=>{
    const key = currentSession.date + '::' + (currentSession.dayName || '(adhoc)');
    const idx = sessions.findIndex(s => (s.date+'::'+(s.dayName||'(adhoc)'))===key);
    if (idx>=0) sessions[idx] = JSON.parse(JSON.stringify(currentSession));
    else sessions.push(JSON.parse(JSON.stringify(currentSession)));
    save('pp_sessions', sessions);
    alert('Session saved ✅');
    drawVolumeChart(); computeAndRenderPRs();
  });

  initTimer();
}

// ===== Rest Timer =====
let timerSecs = 90;
let timerId = null;
let lastPreset = 90;

function fmtMMSS(s){ const m = Math.floor(s/60), ss = s%60; return [String(m).padStart(2,'0'), String(ss).padStart(2,'0')]; }
function paintTimer(){
  const [mm, ss] = fmtMMSS(timerSecs);
  q('#timerMM').textContent = mm;
  q('#timerSS').textContent = ss;
  q('.timer-display').classList.toggle('timer-ending', timerSecs <= 5 && timerSecs > 0);
}
function tick(){
  if (timerSecs <= 0){ clearInterval(timerId); timerId=null;
    try{ if (navigator.vibrate) navigator.vibrate([200,80,200]); }catch{}
    document.title = '⏰ Rest up!';
    setTimeout(()=>{ document.title='Pump Pilot'; }, 1500);
    return;
  }
  timerSecs--; paintTimer();
}
function startTimer(){ if (timerId) clearInterval(timerId); timerId = setInterval(tick, 1000); }
function pauseTimer(){ if (timerId){ clearInterval(timerId); timerId = null; } }
function resetTimer(sec = lastPreset){ timerSecs = sec; lastPreset = sec; paintTimer(); }
function initTimer(){
  qa('[data-timer]').forEach(b=> b.addEventListener('click', ()=> resetTimer(parseInt(b.dataset.timer,10))));
  q('#timerStart')?.addEventListener('click', startTimer);
  q('#timerPause')?.addEventListener('click', pauseTimer);
  q('#timerReset')?.addEventListener('click', ()=> resetTimer());
  resetTimer(90); paintTimer();
}

// ===== Progress (charts + PRs) =====
let volChart = null, bwChartDash = null, bwChartProg = null;

function sessionVolume(s){
  let vol = 0;
  (s.movements||[]).forEach(m=>{
    (m.sets||[]).forEach(x=>{
      const w = parseFloat(x.weight), r = parseFloat(x.reps);
      if (!isNaN(w) && !isNaN(r)) vol += w*r;
    });
  });
  return Math.round(vol);
}
function buildVolumeSeries(){
  const sorted = [...sessions].sort((a,b)=>a.date.localeCompare(b.date));
  return sorted.map(s => ({ date: s.date, vol: sessionVolume(s) })).slice(-20);
}
function drawVolumeChart(){
  const series = buildVolumeSeries();
  const ctx = q('#volChart')?.getContext('2d'); if (!ctx) return;
  if (!volChart){
    volChart = new Chart(ctx, {
      type: 'line',
      data: { labels: series.map(x=>x.date.slice(5)), datasets:[{ label:'Volume', data: series.map(x=>x.vol), tension:.3, borderWidth:2 }] },
      options: { responsive:true, plugins:{legend:{display:false}}, scales:{ x:{grid:{color:'rgba(255,255,255,.06)'}}, y:{grid:{color:'rgba(255,255,255,.06)'}} } }
    });
  } else {
    volChart.data.labels = series.map(x=>x.date.slice(5));
    volChart.data.datasets[0].data = series.map(x=>x.vol);
    volChart.update();
  }
}
function buildBWSeries(){
  const sorted = [...bodyweights].sort((a,b)=>a.date.localeCompare(b.date)).slice(-30);
  return sorted;
}
function drawBWCharts(){
  const s1 = buildBWSeries();
  const ctx1 = q('#bwChartDash')?.getContext('2d');
  if (ctx1){
    if (!bwChartDash){
      bwChartDash = new Chart(ctx1, {
        type:'line',
        data:{ labels:s1.map(x=>x.date.slice(5)), datasets:[{label:'BW', data:s1.map(x=>x.weight), tension:.3, borderWidth:2}] },
        options:{ responsive:true, plugins:{legend:{display:false}}, scales:{x:{grid:{color:'rgba(255,255,255,.06)'}}, y:{grid:{color:'rgba(255,255,255,.06)'}}}}
      });
    } else {
      bwChartDash.data.labels = s1.map(x=>x.date.slice(5));
      bwChartDash.data.datasets[0].data = s1.map(x=>x.weight);
      bwChartDash.update();
    }
  }
  const s2 = buildBWSeries();
  const ctx2 = q('#bwChartProg')?.getContext('2d');
  if (ctx2){
    if (!bwChartProg){
      bwChartProg = new Chart(ctx2, {
        type:'line',
        data:{ labels:s2.map(x=>x.date.slice(5)), datasets:[{label:'BW', data:s2.map(x=>x.weight), tension:.3, borderWidth:2}] },
        options:{ responsive:true, plugins:{legend:{display:false}}, scales:{x:{grid:{color:'rgba(255,255,255,.06)'}}, y:{grid:{color:'rgba(255,255,255,.06)'}}}}
      });
    } else {
      bwChartProg.data.labels = s2.map(x=>x.date.slice(5));
      bwChartProg.data.datasets[0].data = s2.map(x=>x.weight);
      bwChartProg.update();
    }
  }
}
function estimate1RM(weight, reps){ 
  const w = parseFloat(weight), r = parseFloat(reps);
  if (isNaN(w) || isNaN(r) || r<=0) return 0;
  return w * (1 + r/30);
}
function computeAndRenderPRs(){
  const best = new Map();
  sessions.forEach(s=>{
    (s.movements||[]).forEach(m=>{
      (m.sets||[]).forEach(set=>{
        const one = estimate1RM(set.weight, set.reps);
        if (one > 0){
          const cur = best.get(m.exId) || { exName: m.name, oneRM: 0, date: s.date };
          if (one > cur.oneRM) best.set(m.exId, { exName: m.name, oneRM: one, date: s.date });
        }
      });
    });
  });

  const list = q('#prList');
  if (!list) return;
  list.innerHTML = '';
  const items = [...best.values()].sort((a,b)=>b.oneRM - a.oneRM).slice(0, 10);
  if (!items.length){ list.innerHTML = '<li class="muted">No PRs yet — log some sets!</li>'; return; }
  items.forEach(pr=>{
    const li = document.createElement('li');
    li.innerHTML = `<strong>${pr.exName}</strong> — est 1RM <strong>${pr.oneRM.toFixed(1)}</strong> on <em>${pr.date}</em>`;
    list.appendChild(li);
  });
}

// ===== Check-ins (lightbox, delete, history, compare) =====
const POSES = [
  { id:'front-relaxed', name:'Front Relaxed' },
  { id:'side-relaxed',  name:'Side Relaxed' },
  { id:'back-relaxed',  name:'Back Relaxed' },
  { id:'front-db',      name:'Front Double Biceps' },
  { id:'back-db',       name:'Back Double Biceps' },
  { id:'side-chest',    name:'Side Chest' },
  { id:'side-triceps',  name:'Side Triceps' },
  { id:'most-muscular', name:'Most Muscular' },
];

let compareSelected = []; // photoIds
let compareZoom = 1;
const cmpTransforms = new Map();

function chipToggleGroup(rootSel, dataAttr, storageKey){
  const chips = qa(`[${dataAttr}]`, q(rootSel) || document);
  chips.forEach(c => c.addEventListener('click', ()=>{
    chips.forEach(x=>x.classList.remove('chip--active'));
    c.classList.add('chip--active');
    localStorage.setItem(storageKey, c.getAttribute(dataAttr));
  }));
  const saved = localStorage.getItem(storageKey);
  if (saved) chips.forEach(x=> x.classList.toggle('chip--active', x.getAttribute(dataAttr)===saved));
}

function renderPoseGrid(containerId, type){
  const wrap = q(containerId); wrap.innerHTML='';
  POSES.forEach(p=>{
    const card = document.createElement('div'); card.className='pose-card';
    card.innerHTML = `
      <h5>${p.name}</h5>
      <label class="drop">
        <input type="file" accept="image/*" />
        <span>Drop or click to upload</span>
      </label>
      <img class="pose-preview" data-prev="${type}:${p.id}" alt="">
    `;
    const input = card.querySelector('input');
    input.addEventListener('change', async (e)=>{
      const file = e.target.files?.[0]; if (!file) return;
      const url = URL.createObjectURL(file);
      card.querySelector('.pose-preview').src = url;
      card.dataset.fileId = url;
      card.dataset.poseId = p.id;
    });
    wrap.appendChild(card);
  });
}

async function collectPoseUploads(containerId, type){
  const wrap = q(containerId);
  const cards = qa('.pose-card', wrap);
  const out = [];
  for (const card of cards){
    const input = card.querySelector('input');
    const file = input?.files?.[0];
    if (file){
      const photoId = await storePhoto(file, card.dataset.poseId, type);
      out.push({ poseId: card.dataset.poseId, photoId });
    }
  }
  return out;
}

async function deletePhoto(photoId){
  await del('photos', photoId);
  const all = await getAll('checkins');
  for (const rec of all){
    rec.fasted = (rec.fasted || []).filter(x => x.photoId !== photoId);
    rec.pump   = (rec.pump   || []).filter(x => x.photoId !== photoId);
    await put('checkins', rec);
  }
  compareSelected = compareSelected.filter(id => id !== photoId);
}

async function openLightbox(photoId){
  const img = q('#lightboxImg');
  const url = await photoUrl(photoId);
  img.src = url || '';
  const all = await getAll('checkins');
  let meta = '';
  for (const c of all){
    const hit = (c.fasted||[]).concat(c.pump||[]).find(p => p.photoId === photoId);
    if (hit){ meta = `${c.date} — ${c.dayName || '(None)'} — ${c.intensity} — Pose: ${hit.poseId}`; break; }
  }
  q('#lightboxMeta').textContent = meta;
  q('#lightbox').classList.remove('hidden');
}
function closeLightbox(){ q('#lightbox').classList.add('hidden'); q('#lightboxImg').src=''; }
async function downloadPhoto(photoId){
  const rec = await getById('photos', photoId);
  if (!rec) return;
  const url = URL.createObjectURL(rec.blob);
  const a = document.createElement('a'); a.href = url; a.download = `pump-pilot-${photoId}.jpg`; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// Compare zoom/pan
function applyCompareTransforms(){
  qa('.zoom-img').forEach(img=>{
    const id = img.getAttribute('data-pid');
    const pos = cmpTransforms.get(id) || {x:0,y:0};
    img.style.transform = `translate(${pos.x}px, ${pos.y}px) scale(${compareZoom})`;
  });
}
function initDrag(img){
  let dragging = false;
  let startX=0, startY=0;
  let baseX=0, baseY=0;

  img.addEventListener('mousedown', e=>{
    dragging = true;
    img.classList.add('dragging');
    startX = e.clientX; startY = e.clientY;
    const id = img.getAttribute('data-pid');
    const pos = cmpTransforms.get(id) || {x:0,y:0};
    baseX = pos.x; baseY = pos.y;
    e.preventDefault();
  });
  window.addEventListener('mousemove', e=>{
    if (!dragging) return;
    const id = img.getAttribute('data-pid');
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    cmpTransforms.set(id, { x: baseX + dx, y: baseY + dy });
    applyCompareTransforms();
  });
  window.addEventListener('mouseup', ()=>{
    if (dragging){ dragging = false; img.classList.remove('dragging'); }
  });
}

async function renderHistory(){
  const dayFilter = q('#histDayFilter').value;
  const intFilter = q('#histIntFilter').value;

  let items = await getAll('checkins');
  items.sort((a,b)=> b.date.localeCompare(a.date));
  if (dayFilter) items = items.filter(c => (c.dayName||'') === (mesoDays[parseInt(dayFilter,10)]?.name || c.dayName));
  if (intFilter) items = items.filter(c => c.intensity === intFilter);

  const list = q('#checkinList'); list.innerHTML='';
  const compareGrid = q('#compareGrid'); compareGrid.innerHTML='';

  for (const c of items){
    const li = document.createElement('li'); li.className='day-item';
    const title = document.createElement('div'); title.style.flex='1';
    const dayName = c.dayName || '(None)';
    title.innerHTML = `<strong>${c.date}</strong> — ${dayName} — <em>${c.intensity}</em> — BW: <strong>${c.bw ?? '—'}</strong>`;
    const imgs = document.createElement('div'); imgs.style.display='flex'; imgs.style.gap='6px'; imgs.style.flexWrap='wrap';

    const thumbs = (c.fasted||[]).concat(c.pump||[]).slice(0,4);
    for (const ph of thumbs){
      const div = document.createElement('div'); div.className='thumb'; div.style.width='70px';
      div.innerHTML = `<img alt="${ph.poseId}" data-open="${ph.photoId}">`;
      const img = div.querySelector('img');
      img.style.width='100%'; img.style.aspectRatio='3/4'; img.style.objectFit='cover';
      imgs.appendChild(div);
      photoUrl(ph.photoId).then(url => img.src = url);
      img.addEventListener('click', ()=> openLightbox(ph.photoId));

      const t = document.createElement('div'); t.className='thumb';
      t.innerHTML = `<input type="checkbox" data-photo="${ph.photoId}"><img alt="${ph.poseId}" data-open="${ph.photoId}">`;
      compareGrid.appendChild(t);
      const timg = t.querySelector('img');
      photoUrl(ph.photoId).then(url => timg.src = url);
      timg.addEventListener('click', ()=> openLightbox(ph.photoId));
    }

    li.append(title, imgs);
    list.appendChild(li);
  }

  qa('#compareGrid input[type="checkbox"]').forEach(cb=>{
    cb.addEventListener('change', async ()=>{
      const id = cb.getAttribute('data-photo');
      if (cb.checked){
        if (compareSelected.length >= 4){ cb.checked=false; return; }
        compareSelected.push(id);
      } else {
        compareSelected = compareSelected.filter(x=>x!==id);
      }
      await renderCompareStage();
    });
  });

  await renderCompareStage();
}

async function renderCompareStage(){
  const stage = q('#compareStage'); stage.innerHTML='';
  for (let i=0;i<4;i++){
    const slot = document.createElement('div'); slot.className='slot';
    const id = compareSelected[i];
    if (id){
      const box = document.createElement('div'); box.className='zoom-box';
      const img = document.createElement('img'); img.className='zoom-img'; img.setAttribute('data-pid', id);
      const url = await photoUrl(id); img.src = url || '';
      box.appendChild(img); slot.appendChild(box); stage.appendChild(slot);
      if (!cmpTransforms.has(id)) cmpTransforms.set(id, {x:0,y:0});
      initDrag(img);
      img.addEventListener('dblclick', ()=> openLightbox(id));
    } else {
      slot.textContent = '—';
      stage.appendChild(slot);
    }
  }
  applyCompareTransforms();
}

function initCompareControls(){
  const range = q('#cmpZoomRange');
  const out = q('#cmpZoomOut'), plus = q('#cmpZoomIn'), reset = q('#cmpZoomReset');
  const clamp = v => Math.max(1, Math.min(3, v));
  range.addEventListener('input', ()=>{ compareZoom = clamp(parseFloat(range.value)); applyCompareTransforms(); });
  out.addEventListener('click', ()=>{ compareZoom = clamp(compareZoom - 0.1); range.value = compareZoom.toFixed(1); applyCompareTransforms(); });
  plus.addEventListener('click', ()=>{ compareZoom = clamp(compareZoom + 0.1); range.value = compareZoom.toFixed(1); applyCompareTransforms(); });
  reset.addEventListener('click', ()=>{
    compareZoom = 1; range.value = '1';
    compareSelected.forEach(id => cmpTransforms.set(id, {x:0,y:0}));
    applyCompareTransforms();
  });
}

function initLightbox(){
  q('#lbClose').addEventListener('click', closeLightbox);
  q('#lightbox').addEventListener('click', (e)=>{ if (e.target.id === 'lightbox') closeLightbox(); });
  q('#lbDownload').addEventListener('click', ()=>{ const imgId = q('#lightboxImg').src; if (imgId && window.lbCurrentId) downloadPhoto(window.lbCurrentId); });
  window.lbCurrentId = null;
  const _open = openLightbox;
  openLightbox = async (pid)=>{ window.lbCurrentId = pid; await _open(pid); };
  q('#lbDelete').addEventListener('click', async ()=>{
    if (!window.lbCurrentId) return;
    if (!confirm('Delete this photo? This cannot be undone.')) return;
    await deletePhoto(window.lbCurrentId);
    closeLightbox();
    await renderHistory();
    await renderPlanPhotos(planDate);
  });
}

function initCheckins(){
  q('#ciDate').value = todayISO();
  renderMesoDaySelects();
  chipToggleGroup('#view-checkins', 'data-ci-intensity', 'pp_ci_intensity');

  renderPoseGrid('#poseFasted', 'fasted');
  renderPoseGrid('#posePump',   'pump');

  q('#histDayFilter')?.addEventListener('change', renderHistory);
  q('#histIntFilter')?.addEventListener('change', renderHistory);

  q('#btnSaveCheckin')?.addEventListener('click', async ()=>{
    const date = q('#ciDate').value || todayISO();
    const dayIdx = q('#ciDay').value;
    const dayName = dayIdx ? (mesoDays[parseInt(dayIdx,10)]?.name || '') : '';
    const intensity = (qa('[data-ci-intensity]').find(x=>x.classList.contains('chip--active'))?.getAttribute('data-ci-intensity')) || 'medium';
    const bw = parseFloat(q('#ciBW').value) || null;

    const fasted = await collectPoseUploads('#poseFasted', 'fasted');
    const pump   = await collectPoseUploads('#posePump',   'pump');

    const rec = { id: uuid('ci'), date, dayName, intensity, bw, fasted, pump };
    await put('checkins', rec);

    if (bw){
      const entry = { date, weight: bw };
      bodyweights = bodyweights.filter(b => b.date !== entry.date).concat([entry]).sort((a,b)=>a.date.localeCompare(b.date));
      save('pp_bodyweights', bodyweights);
      drawBWCharts();
      if (date === planDate) q('#planBW').textContent = bw;
    }

    alert('Check-in saved ✅');
    renderHistory();
    if (date === planDate) renderPlanPhotos(planDate);
  });

  initCompareControls();
  initLightbox();
  renderHistory();
}

// ===== Nutrition editor =====
let nutriDate = todayISO();

function paintNutriProfile(profile){
  qa('#nutriProfiles .chip').forEach(c => c.classList.toggle('active', c.dataset.np === profile));
}
function refreshNutriCals(){
  const P = +q('#np').value || 0;
  const C = +q('#nc').value || 0;
  const F = +q('#nf').value || 0;
  const cal = 4*P + 4*C + 9*F;
  const high = macroCals(MACRO_DEFAULTS.high);
  const pct = Math.max(0, Math.min(100, Math.round((cal/high)*100)));
  q('#nutriCalFill').style.width = pct + '%';
  q('#nutriCalLabel').textContent = `${Math.round(cal).toLocaleString()} kcal`;
}
function loadNutritionEditor(){
  nutriDate = localStorage.getItem('pp_nutri_edit_date') || todayISO();
  q('#nutriDate').value = nutriDate;

  const plan = getPlan(nutriDate);
  paintNutriProfile(plan.macros.profile);
  q('#np').value = plan.macros.protein;
  q('#nc').value = plan.macros.carbs;
  q('#nf').value = plan.macros.fat;
  refreshNutriCals();
}
function initNutrition(){
  q('#nutriDate').addEventListener('change', e=>{
    nutriDate = e.target.value || todayISO();
    localStorage.setItem('pp_nutri_edit_date', nutriDate);
    const plan = getPlan(nutriDate);
    paintNutriProfile(plan.macros.profile);
    q('#np').value = plan.macros.protein;
    q('#nc').value = plan.macros.carbs;
    q('#nf').value = plan.macros.fat;
    refreshNutriCals();
  });

  qa('#nutriProfiles .chip').forEach(ch=>{
    ch.addEventListener('click', ()=>{
      qa('#nutriProfiles .chip').forEach(x=>x.classList.remove('active'));
      ch.classList.add('active');
      const prof = ch.dataset.np;
      const def  = MACRO_DEFAULTS[prof];
      q('#np').value = def.protein;
      q('#nc').value = def.carbs;
      q('#nf').value = def.fat;
      refreshNutriCals();
    });
  });

  ['#np','#nc','#nf'].forEach(sel => q(sel).addEventListener('input', refreshNutriCals));

  q('#nutriSave').addEventListener('click', ()=>{
    const profile = qa('#nutriProfiles .chip').find(x=>x.classList.contains('active'))?.dataset.np || 'medium';
    const P = +q('#np').value || 0;
    const C = +q('#nc').value || 0;
    const F = +q('#nf').value || 0;
    setPlan(nutriDate, { macros:{ profile, protein:P, carbs:C, fat:F } });
    alert('Macros saved ✅');

    if (nutriDate === planDate){
      q('#planMacros').textContent = macroLine(getPlan(planDate).macros);
      renderCalBar(profile, getPlan(planDate).macros);
    }
  });

  q('#nutriBack').addEventListener('click', ()=>{
    planDate = todayISO();
    setView('dashboard');
  });

  loadNutritionEditor();
}

// ===== Boot =====
window.addEventListener('DOMContentLoaded', () => {
  q('#btnSignIn')?.addEventListener('click', doSignIn);
  q('#btnSignUp')?.addEventListener('click', doSignUp);
  q('#btnSignOut')?.addEventListener('click', doSignOut);

  initNav();
  initPlan();
  initMeso();
  initExercises();
  initTraining();
  initCheckins();
  initNutrition();

  drawVolumeChart();
  drawBWCharts();
  computeAndRenderPRs();
});
