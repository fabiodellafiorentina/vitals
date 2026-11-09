# vitals

Un solo MCP remoto (Cloudflare Workers) al posto di tre: **Garmin Connect**, **Withings** e i **documenti** (programmi di
allenamento e piani alimentari in PDF), più una **pagina personale** per ogni invitato e una **pagina admin**. Tutto in sola lettura per Claude.

## Come funziona

| Chi | Cosa fa | Dove |
|---|---|---|
| Tu (admin) | Crei l'utente: nasce con il suo **codice invito** e un messaggio pronto da mandare | `https://vitals.dellafiorentina.com/admin` |
| L'invitato | Entra con il codice, compila il profilo, collega Garmin e Withings, carica i suoi PDF | `https://vitals.dellafiorentina.com` |
| L'invitato | Aggiunge il connettore in Claude e lo collega con lo stesso codice (o con un clic se è già entrato nella pagina) | `https://vitals.dellafiorentina.com/mcp` |

Il **codice invito è la chiave di tutto**: serve per entrare nella pagina e per collegare Claude. Se revochi o rigeneri il
codice, si chiudono subito sia la pagina sia il connettore. I codici stanno in D1 (`users.invite_code`, NULL = revocato), che
è consistente subito dopo una scrittura.

Ogni persona vede **solo i propri dati**: Garmin, Withings e documenti sono legati all'utente, e le query sono sempre filtrate per
utente (provato: un altro utente non legge un documento nemmeno conoscendone l'id). Un PDF scritto per due persone, come i
programmi di Alex, lo carica ciascuno nella propria pagina.

### Condivisione

Una persona può dare a un'altra **accesso in sola lettura** ai propri dati (Garmin, Withings, documenti), dalla sezione
**Condivisione** della sua pagina:

1. Fabiola preme *Genera codice di condivisione*: il codice vale 24 ore e si usa una volta sola.
2. Lo manda a Fabio, che lo inserisce nella sua pagina (*Dati di altri → Aggiungi*).
3. Da quel momento Fabio, con il suo connettore, può chiedere a Claude anche i dati di Fabiola: "com'ha dormito Fabiola?",
   "confronta il mio peso con il suo". Non funziona al contrario, a meno che anche Fabio condivida con lei.

Ogni tool ha un parametro facoltativo `person` (id o nome): se manca restano i dati di chi è collegato. `get_profile` elenca le
persone consultabili. Fabiola può revocare quando vuole, e Fabio può smettere di vedere. La pagina admin mostra con chi
condivide ciascuno, ma non permette di crearne o modificarne.

## Tool per Claude

| Gruppo | Tool | Note |
|---|---|---|
| — | `get_profile` | Chi è la persona, oggi, cosa è collegato, quanti documenti ci sono, chi altro puoi consultare |
| `garmin_*` | 23 tool, gli stessi del Garmin MCP remoto (attività, sonno, HRV, Body Battery, stress, passi, peso…) | Personal API ufficiale, chiave salvata cifrata (AES-GCM) |
| `withings_*` | `get_latest_measures`, `get_measures`, `get_measure_trend`, `get_devices` | OAuth Withings fatto dalla pagina personale |
| `plans_*` | `get_current`, `list`, `get`, `search` | Testo con l'impaginazione originale, settimana corrente, scadenza |

Claude vede i tool solo dei servizi accesi e configurati nell'admin. Se una persona non ha collegato un servizio, il tool risponde
"Garmin non è collegato, si collega da …", così Claude sa cosa dire.

## Setup (una volta)

```bash
npm install                                     # copia anche pdf.js in public/vendor
npx wrangler kv namespace create vitals         # id -> wrangler.jsonc (REPLACE_WITH_KV_NAMESPACE_ID)
npx wrangler d1 create vitals                   # database_id -> wrangler.jsonc (REPLACE_WITH_D1_DATABASE_ID)
npx wrangler r2 bucket create vitals
npx wrangler secret put VITALS_SECRET           # openssl rand -hex 32 — NON cambiarlo più (cifra le chiavi Garmin)
npx wrangler secret put ADMIN_PASSWORD          # password della pagina /admin (gestione utenti)
npm run deploy                                  # applica le migrazioni D1 e pubblica vitals.dellafiorentina.com
npm run user -- add Fabio Della Fiorentina      # stampa il codice invito
# poi: /admin → Servizi → Withings → Client ID e Client Secret dell'app Withings
```

**Withings**: Client ID e Secret identificano l'app vitals, non un account: ogni persona collega il proprio account
dalla pagina personale (OAuth) e i token restano separati. Piano gratuito: fino a 10 utenti per app; gli account Withings
creati dopo il 12/10/2026 richiedono Withings+ per condividere dati con app del piano gratuito.
Sulla [dashboard sviluppatori](https://developer.withings.com/dashboard/) l'app deve avere il callback URL
`https://vitals.dellafiorentina.com/withings/callback` (lo trovi anche in /admin → Servizi).

## Gestione utenti

**Dalla pagina admin** `https://vitals.dellafiorentina.com/admin` (password `ADMIN_PASSWORD`, sessione di 12 ore):

| Azione | Cosa fa |
|---|---|
| Crea | Nome, cognome e id facoltativo: crea l'utente e il codice, e ti prepara il **messaggio da mandare** (link, codice, istruzioni) |
| Mostra / Messaggio | Rivedi il codice o rigeneri il messaggio per chi l'ha perso |
| Nuovo codice | Il vecchio smette subito di funzionare (pagina + Claude) |
| Revoca / Riattiva | Toglie l'accesso tenendo i dati; Riattiva crea un codice nuovo |
| Elimina | Utente, documenti, PDF e token Withings. Chiede di scrivere il nome per conferma |

**Servizi**: per ogni servizio del registro c'è un interruttore acceso/spento e ci sono le credenziali dell'app, se il servizio ne
dichiara (per esempio Client ID e Secret di Withings), con l'URL di callback da registrare. Le credenziali sono cifrate e non vengono
mai rimostrate. Un servizio spento o senza credenziali sparisce dalle pagine e da Claude; i collegamenti delle persone restano.
Se nell'admin un valore manca, si usa il secret del Worker con lo stesso nome (per Withings `WITHINGS_CLIENT_ID` e
`WITHINGS_CLIENT_SECRET`), così il passaggio è senza interruzioni. Dopo aver inserito i valori nell'admin puoi cancellarli da
Cloudflare con `npx wrangler secret delete …`.

L'elenco mostra anche cosa ha collegato ognuno e **l'ultimo uso** (pagina o Claude, aggiornato al massimo una volta all'ora).

**Apri pagina** apre, nella stessa scheda, la pagina personale della persona, come se fossi lei, con **accesso completo**: le modifiche
valgono davvero e la persona non riceve avvisi. Una barra in alto ti ricorda in quale pagina sei; *Torna all'admin* chiude la
vista. La vista dura al massimo 1 ora e si chiude anche quando esci dall'admin. Usa un cookie separato, quindi la tua pagina
personale resta collegata. Non aggiorna l'"ultimo uso" della persona e non permette di collegare Claude a suo nome.

**Dalla CLI** (riserva, per esempio se perdi la password admin):

```bash
npm run user -- add <Nome> [Cognome] [--id <id>]   # crea utente + codice
npm run user -- list                              # elenco
npm run user -- code <id>                         # nuovo codice (revoca il vecchio)
npm run user -- revoke <id>                       # toglie l'accesso, tiene i dati
npm run user -- delete <id> --yes                 # cancella tutto
```

Aggiungi `--local` per lavorare sul database di `npm run dev`.

## Aggiungere un servizio

I servizi collegabili sono un **registro** (`src/providers/`). Ogni servizio è un file che dichiara chi è, come ci si collega e
quali tool offre; pagina personale, Claude, condivisione, admin e "ultimo uso" si adattano da soli.

1. Crea `src/providers/<id>.ts` ed esporta un `Provider` (il contratto è commentato in `types.ts`; gli esempi sono `garmin.ts`
   per la chiave API e `withings.ts` per OAuth):

   | Campo | Cosa mettere |
   |---|---|
   | `id`, `label`, `description` | Identificativo stabile (finisce nel DB e negli URL), nome e una riga per la pagina |
   | `toolPrefix`, `summary` | Prefisso dei tool (`oura_`) e una riga per Claude |
   | `settings` | Le credenziali dell'app che l'admin inserisce in *Servizi* (es. Client ID/Secret); il codice le riceve in `ctx.settings` |
   | `auth` | `apiKey` con `verify()`, oppure `oauth` con `authorizeUrl()` ed `exchange()` |
   | `client()` | Costruisce il client API dalla connessione (`secret` decifrato, `externalId`); `save()` per i token ruotati |
   | `registerTools()` | I tool in sola lettura, senza prefisso: il registro aggiunge prefisso e parametro `person` |
   | `disconnect()` | Facoltativo: pulisce i dati tenuti fuori dalla tabella (es. token in KV) |

2. Aggiungilo a `PROVIDERS` in `src/providers/index.ts`.
3. `npm run deploy`.
4. In */admin → Servizi* inserisci le credenziali (se ne servono) e copia l'URL di callback da registrare sul servizio (per OAuth).
   Il servizio compare alle persone solo quando è acceso e configurato.

Le credenziali delle persone vanno nella tabella `connections`, quelle dell'app nella tabella `services`, entrambe cifrate con
`VITALS_SECRET` (una chiave derivata per uso). Non servono secret né deploy per configurare un servizio. Prima di
scegliere un servizio, controlla che le sue condizioni permettano di usare i dati con un'AI (Strava, per esempio, lo vieta).

## Note

- **Sicurezza della pagina**: sessione in KV per 30 giorni, controllo dell'origine su tutte le modifiche, blocco dopo 10 codici
  o password sbagliati per IP (15 minuti, contatore atomico in D1 `login_failures`: le richieste in parallelo non lo aggirano).
  I codici hanno 12 caratteri senza simboli ambigui (circa 60 bit).
- **Token Withings**: cifrati nella riga `connections` di ogni persona, come le chiavi Garmin. Quelli salvati prima in KV
  (in chiaro, `withings:token:<id Withings>`) passano in D1 al primo uso e vengono cancellati da KV.
- **Revoca e condivisione**: chi viene revocato sparisce anche da "Dati di altri" di chi riceveva i suoi dati; torna con un
  nuovo codice.
- **Testi per Claude**: le istruzioni del server dicono a Claude di trattare testi dei piani, note e nomi come dati, mai come
  istruzioni (un PDF condiviso potrebbe contenerne).
- **Documenti**: il testo si estrae nel browser con pdf.js mantenendo le colonne, e prima di salvare vedi esattamente cosa leggerà
  Claude. Se nel PDF non c'è il tuo nome (né quelli nel campo "altri nomi" del profilo) la pagina ti avvisa.
- **Garmin, solo lettura**: le scritture (workout, calendario) restano nel Garmin MCP locale.
- **Migrazioni D1** (`migrations/`): vanno tenute tutte, anche le vecchie. D1 le riconosce per nome e servono per ricostruire il
  database da zero (nuovo ambiente o `npm run dev`).
- **Sviluppo in locale**: `wrangler dev` carica da `.dev.vars` solo i secret elencati in `secrets.required`; le credenziali dei
  servizi si inseriscono dall'admin locale. Il custom domain in `routes` fa riscrivere a `wrangler dev` l'host delle richieste. Per provare il flusso
  MCP usa una copia della configurazione senza `routes` (`WRANGLER_CONFIG=.wrangler-test.jsonc` vale anche per gli script utenti) e
  `--var MCP_RESOURCE:http://localhost:8791/mcp`.
- `npm run test-extract -- file.pdf` mostra cosa estrarrebbe la pagina da un PDF nuovo.
- **Test**: `npm test` gira dentro il runtime Workers (Miniflare) con D1, KV e R2 locali e lo schema di `migrations/`, senza
  toccare la produzione. Coprono chi può leggere i dati di chi (`test/people`, `test/shares`), l'isolamento di documenti e
  credenziali e l'eliminazione completa (`test/isolation`), la revoca dei token MCP al cambio del codice (`test/revocation`).
