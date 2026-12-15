# IronVault — Specialized E-Commerce Store for Strength Equipment & Athletic Gear

> Proiect Semestrial E-Commerce (An Academic 2026–2027)  
> Magazin online dedicat echipamentelor de forță, atleților și pasionaților de home gym.

---

## 👥 Echipa & Roluri (Team Governance)

* **Bujor David Marian**: Backend Architecture, DB & Webhooks (`A3`, `A4`, `A6`, `A7`, `A10`, `A12`)
* **Barabas Gabriel**: Frontend Views, UI/UX & Responsive Flow (`A1`, `A2`, `A5`, `A8`, `A9`, `A11`)

---

## 📊 Matrice Cerințe & Status Curent

| Modul | Cerință | Responsabil | Status | Descriere |
| :--- | :--- | :--- | :---: | :--- |
| **A1** | Product Catalog | Gabriel | ✅ Finalizat | Grid paginat (≤24 produse/pagină), categorii dedicate, pagină detaliată de produs, tratare 404. |
| **A2** | Basic Search | Gabriel | ✅ Finalizat | Căutare în timp real după denumire, filtrare fără reîncărcare de pagină, stare curată pentru căutări fără rezultate. |
| **A3** | Shopping Cart | David / Gabriel | ✅ Finalizat | Drawer lateral glisant (slide-out cart), badge cantitate în antet, adăugare din pagina de produs, ajustare cantitate/ștergere, validare și limitare strictă la stocul disponibil, persistență locală și pregătire integrare API. |
| **A4** | User Accounts | David | ✅ Finalizat | Înregistrare & autentificare, hash parole (Argon2/bcrypt), salvare profil și model adrese de livrare multiple cu adresă principală. |
| **A5** | Checkout Flow | Gabriel | ⏳ În plan | Wizard comandă în mai mulți pași (date livrare, opțiuni curierat, sumar). |
| **A6** | Sandbox Payment | David | ✅ Finalizat | Sesiune Stripe Checkout (test mode) creată din comanda salvată, pagină de plată sandbox cu carduri de test, webhook semnat HMAC-SHA256 (verificare semnătură, toleranță 5 min, idempotență pe `event.id`, verificare sumă), tranziție Unpaid → Paid doar din webhook, reluare plată din pagina comenzii. |
| **A7** | Stock Management | David | ✅ Finalizat | Stoc persistent, decrementat atomic (tot-sau-nimic) doar la confirmarea plății prin webhook, sub lock exclusiv (Web Locks, echivalentul `SELECT … FOR UPDATE`); dacă stocul s-a epuizat între timp comanda e anulată și rambursată. Verificare stoc înainte de plată, anulare comandă de către client cu restaurare stoc. |
| **A8** | Order History | Gabriel | ✅ Finalizat | Pagina „Comenzile mele” (`/account/orders`) cu data, produsele, totalul și starea live a fiecărei comenzi, filtre (în desfășurare / livrate / anulate), ultimele comenzi în pagina contului, link spre detaliul comenzii. |
| **A9** | Admin Panel | Gabriel | ✅ Finalizat | Panou `/admin` doar pentru rolul admin: CRUD produse (preț, stoc, specificații, încărcare imagine redimensionată automat), categorii (adăugare, redenumire, ștergere doar dacă sunt goale), flux comenzi Plătită → Expediată → Livrată și anulare cu restaurare stoc/rambursare. Cont demo: `admin@ironvault.ro` / `admin2026`. |
| **A10** | Basic Security | David | ✅ Finalizat | Validare cu scheme zod (câmpuri necunoscute respinse), protecție CSRF (verificare `Origin` + doar JSON), headere de securitate (helmet), rate limiting, token secret per comandă pentru plată/rambursare, prețuri recalculate din catalog, verificare proprietar comandă și rol admin pe fiecare operație. Interogări parametrizate: prin Prisma când apare baza de date. |
| **A11** | Responsive Design | Gabriel | 🔄 Continuu | Audit de responsivitate complet pe ecrane mobile de la 360px în sus. |
| **A12** | Automated Tests | David | ✅ Finalizat | 27 de teste de integrare rulate cu o singură comandă (`npm test`): coș, calcul totaluri, confirmare plată prin webhook, stoc și concurență, securitate, plus serverul de plăți cu Stripe simulat. |

---

## 🛠️ Stack Tehnologic

* **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router v7/v8.
* **Calitate Cod**: Oxlint (linter ultra-rapid) & TypeScript strict type checking.
* **Backend & DB (în pregătire)**: Node.js (Express), PostgreSQL, Prisma ORM, Stripe API.

---

## 🚀 Pornire Rapidă (Ghid Dezvoltare Frontend)

### Cerințe preliminare
* **Node.js** (recomandat v20+ sau v24+)
* **npm**

### Pași de rulare:
```powershell
# 1. Navighează în directorul frontend
cd frontend

# 2. Instalează dependențele (dacă nu au fost instalate anterior)
npm install

# 3. Pornește serverul de dezvoltare
npm run dev
```

Aplicația va fi accesibilă la adresa indicată în consolă (implicit `http://localhost:5173/`).

### 💳 Plată sandbox (A6)

Cât timp `VITE_USE_MOCK` este activ, Stripe este simulat în browser (`src/mocks/stripeSandbox.ts`), iar webhook-ul (`src/mocks/webhookServer.ts`) rulează exact logica viitorului endpoint `POST /api/webhook/stripe`: verifică header-ul `Stripe-Signature`, ignoră evenimentele duplicate și abia apoi marchează comanda **Plătită**.

| Card de test | Rezultat |
| :--- | :--- |
| `4242 4242 4242 4242` | Plată reușită → comanda devine *Plătită* |
| `4000 0000 0000 0002` | Card refuzat → comanda rămâne *Așteaptă plata* |
| `4000 0000 0000 9995` | Fonduri insuficiente → comanda rămâne *Așteaptă plata* |

Orice dată de expirare din viitor și orice CVC de 3 cifre. Cu backend-ul real (`VITE_USE_MOCK=false`), webhook-urile se primesc local cu Stripe CLI:

```powershell
stripe listen --forward-to localhost:5000/api/webhook/stripe
```

### 💳 Stripe real în test mode (server de plăți)

Pentru plăți prin Stripe-ul adevărat (pagina `checkout.stripe.com`, webhook-uri reale, rambursări reale):

1. Copiază `.env.example` în `.env` și completează `pk_test_…`, `sk_test_…` și `VITE_USE_REAL_STRIPE=true`.
2. Instalează dependențele: `npm run setup`.
3. Pornește serverul de plăți (port 5000): `npm run server`.
4. Într-un alt terminal, după `stripe login`, pornește redirecționarea webhook-urilor și copiază `whsec_…` afișat în `STRIPE_WEBHOOK_SECRET`:

```powershell
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired,payment_intent.payment_failed --forward-to localhost:5000/api/webhook/stripe
```

5. Pornește frontendul: `npm run dev`.

Serverul (`server/src/index.js`) recalculează suma din catalog, creează sesiunea Stripe, verifică semnătura webhook-ului cu `stripe.webhooks.constructEvent` și face rambursări la anulare sau când stocul s-a epuizat. Restul magazinului (produse, coș, stoc) rulează încă pe date mock până la backend-ul cu PostgreSQL.

### 📦 Gestiune stoc (A7)

Stocul (`src/mocks/inventory.ts`) scade **doar** când webhook-ul confirmă plata, nu la adăugarea în coș sau la plasarea comenzii. Verificarea și scăderea au loc împreună, sub un lock exclusiv comun tuturor taburilor deschise (Web Locks API), la fel ca o tranzacție PostgreSQL cu `SELECT … FOR UPDATE`:

1. se recitește comanda (poate fi fost modificată între timp);
2. se verifică `stoc >= cantitate` pentru **toate** produsele: dacă unul lipsește, nu se scade nimic, comanda devine *Anulată* și plata e rambursată;
3. altfel se scade stocul și comanda devine *Plătită*.

Anularea unei comenzi neexpediate (buton „Anulează comanda”) readuce produsele în stoc și rambursează plata. Pentru a reseta stocul demo: `localStorage.removeItem('ironvault_stock_v1')` în consola browserului.

### 🛠️ Panou de administrare (A9)

Autentifică-te cu `admin@ironvault.ro` / `admin2026`; butonul **Admin** apare în antet (pe mobil: în pagina contului). Clienții obișnuiți primesc 404 pe `/admin`. Ascunderea paginilor nu este protecție: în backend fiecare rută `/api/admin/*` trebuie să verifice rolul pe server (A10).

> Limitare cât timp catalogul e mock: serverul de plăți Stripe calculează prețul din catalogul inițial (`mocks/data.ts`). Produsele adăugate sau prețurile modificate din panou se pot plăti doar cu simularea (`VITE_USE_REAL_STRIPE=false`) până când catalogul ajunge în PostgreSQL.

### 🔒 Securitate (A10)

| Risc | Protecție | Unde |
| :--- | :--- | :--- |
| Date de intrare greșite sau malițioase | Scheme zod stricte pe server (tip, limite, câmpuri necunoscute respinse); aceleași reguli în formulare și în stratul mock | `server/src/schemas.js`, `frontend/src/lib/validation.ts` |
| CSRF | Cererile care modifică ceva trebuie să vină cu `Origin` = magazinul și cu corp JSON (un formular de pe alt site nu poate trimite asta fără preflight CORS) | `server/src/security.js` |
| Prețuri falsificate din browser | Prețurile și totalul se recalculează din catalog, atât la comandă cât și la sesiunea Stripe | `api/orders.ts`, `server/src/app.js` |
| Acces la comenzile altcuiva | Comanda e vizibilă doar proprietarului sau unui admin; la plăți, un token secret per comandă (serverul păstrează doar hash-ul SHA-256) | `mocks/session.ts`, `server/src/security.js` |
| Rute de admin | Fiecare operație de admin verifică rolul din tabelul de utilizatori (403 pentru clienți) | `api/admin.ts` |
| Webhook-uri false | Semnătura Stripe verificată cu `constructEvent`, evenimente idempotente | `server/src/app.js` |
| XSS prin imagini | Doar imagini `data:image/jpeg|png|webp` sau `https:` | `lib/validation.ts` |
| Abuz | Rate limiting, headere de securitate (helmet), corp limitat la 20 KB, fără stack trace în răspunsuri | `server/src/security.js` |
| SQL injection | Nu există încă bază de date; în backend toate interogările trec prin Prisma (parametrizate) | — |

### ✅ Teste automate (A12)

```powershell
npm test
```

Rulează toate testele (Vitest), fără chei Stripe și fără rețea:

| Fișier | Ce verifică |
| :--- | :--- |
| `frontend/src/test/cart.test.ts` | limitarea cantității la stoc, eliminarea produselor epuizate, subtotal și număr de produse, persistența coșului |
| `frontend/src/test/totals.test.ts` | livrare gratuită de la 500 RON, total = subtotal + livrare, prețuri luate din catalog, nu din browser |
| `frontend/src/test/payment.test.ts` | semnătura webhook-ului, plată reușită → *Plătită* + stoc scăzut, card refuzat → *Neplătită*, webhook duplicat, sumă greșită |
| `frontend/src/test/stock.test.ts` | două plăți simultane pentru ultimele bucăți (fără supravânzare), anulare cu restaurare stoc și rambursare |
| `frontend/src/test/security.test.ts` | rute de admin, accesul la comenzile altora, imagini periculoase, parole |
| `server/test/app.test.js` | serverul de plăți: suma din catalog, validare, CSRF, semnătură Stripe, token comandă, rambursare o singură dată, headere |

### Comenzi utile pentru verificare:
```powershell
# Verificare linter
npm run lint

# Testare compilare TypeScript & build de producție
npm run build
```
