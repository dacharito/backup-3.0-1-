# Познай цената — full-stack starter

Това е full-stack проектен пакет за Next.js + Supabase. Включва UI, Google OAuth flow, профили, класация, запис на резултати, административен панел, модериране на обяви и SQL схема с Row Level Security.

## 1. Стартиране локално
1. Инсталирай Node.js 20+.
2. Разархивирай проекта.
3. Копирай `.env.example` като `.env.local`.
4. Създай проект в Supabase и попълни URL и anon key.
5. В Supabase → SQL Editor изпълни `supabase/schema.sql`.
6. В Supabase → Authentication → Providers включи Google и добави OAuth Client ID/Secret от Google Cloud.
7. В Supabase → Authentication → URL Configuration добави локалния callback `http://localhost:3000/auth/callback` и production callback `https://ТВОЯ-ДОМЕЙН/auth/callback`.
8. Изпълни `npm install`, после `npm run dev`.
9. Отвори `http://localhost:3000`.

## 2. Направи първия администратор
След като създадеш акаунт с Google, отвори Supabase SQL Editor и изпълни:
`update public.profiles set role = 'admin' where id = 'UUID-НА-ТВОЯ-ПРОФИЛ';`
UUID се вижда в Authentication → Users. Не давай admin роля през клиентския интерфейс.

## 3. Публикуване
- Качи проекта в частен GitHub repository.
- Импортирай го във Vercel.
- Добави същите `NEXT_PUBLIC_SUPABASE_URL` и `NEXT_PUBLIC_SUPABASE_ANON_KEY` като Environment Variables.
- Deploy.
- Добави production домейна в Supabase Auth URL allow list и Google OAuth redirect URIs.

## 4. Реални автомобилни обяви (безплатен API план)

Избран е apiforcar за първоначален тест: доставчикът описва българския пазар като Mobile.bg + Auto.bg и предлага безплатен план с до 100 заявки дневно / 3000 месечно, без карта. Всяка заявка връща до 20 записа. Провери актуалните лимити и условия преди употреба: https://www.apiforcar.com/bg/bulgaria-used-car-api и https://www.apiforcar.com/docs.

### Настройка
1. Вземи безплатен ключ от https://www.apiforcar.com/bg/contact?market=bg&plan=free.
2. В Supabase SQL Editor изпълни актуалния `supabase/schema.sql` (за нова база). За вече създадена база приложи миграцията `supabase/migrations/20261226_car_feed_eur.sql`.
3. Добави server-only променливите в `.env.local` (не използвай `NEXT_PUBLIC_` за тайните): `APIFORCAR_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `IMPORT_SECRET`.
4. Стартирай сайта и изпрати POST заявка към `/api/import-cars` с `Authorization: Bearer <IMPORT_SECRET>` и JSON `{ "pages": 3 }`. Това внася до 60 коли на изпълнение.
5. По подразбиране импортираните записи са `draft`. Прегледай ги в `/admin` и ги публикувай след потвърждение, че правата за показване на данните и снимките го позволяват.

Важно: API доставчикът изрично посочва, че не притежава базовите обяви/снимки и че клиентът носи отговорност за разрешената им употреба. Затова автоматичното публикуване е изключено по подразбиране. Не включвай `PUBLISH_IMPORTED_LISTINGS=true`, докато не получиш писмено потвърждение за правото да показваш снимки/цени/описания в публична игра. API данните са в EUR; проектът вече използва EUR за цените.


## 5. Какво още е нужно преди публично пускане
- Реални Supabase и Google OAuth credentials (не са включени).
- Домейн и хостинг акаунт.
- Пълна политика за поверителност и условия за ползване, съобразени с GDPR.
- Защити срещу злоупотреби: rate limits, антибот, проверка на отговорите на сървъра и audit log.
- Потвърден, правомерен източник на обяви/цени и процес за изтичане/архивиране на стари обяви.
- Сървърно изчисляване на точките преди реално състезателно пускане. Настоящият starter е MVP и клиентският game flow трябва да бъде затегнат преди награди/платени функции.

## Структура
- `app/` — страници, игра, профил, вход, админ панел
- `lib/supabase/` — Supabase browser/server clients
- `supabase/schema.sql` — таблици, функции, индекси и RLS

## Режим без профили и Google OAuth

Играчите могат да играят като гости. Не е необходима регистрация. Точките се пазят само в текущата сесия на браузъра; постоянна класация ще се добави отделно.

Администраторът влиза с парола на `/login`. Добави в `.env.local`:

```env
ADMIN_PASSWORD=твоя-дълга-уникална-парола
ADMIN_SESSION_SECRET=случайна-стойност-поне-32-символа
```

`ADMIN_SESSION_SECRET` подписва httpOnly cookie с 8-часов срок. Не използвай API ключове или Supabase service role key като администраторска парола. След промяна на `.env.local` рестартирай `npm run dev`.

Административният панел `/admin` използва сървърни API маршрути и Supabase service role key само от сървъра. Никога не поставяй `SUPABASE_SERVICE_ROLE_KEY` в променлива с префикс `NEXT_PUBLIC_`.

Публичната игра зарежда само одобрените обяви. Цената не се изпраща при зареждане на списъка; тя се проверява на сървъра при изпращане на предположението. Резултатите на гостите не се записват в профили или глобална класация.

## Guest nicknames and global leaderboard

This version adds password-free player identities based on a public nickname. Each browser stores a random private guest token locally; the server stores only its SHA-256 hash. The nickname and scores are public in the leaderboard. Players should not use real names, email addresses, phone numbers, or other identifying information. Clearing browser storage or changing devices loses access to that guest identity; nickname recovery is not currently implemented.

### Required Supabase migration

Before using nickname registration and the leaderboard, open **Supabase → SQL Editor → New query** and run the complete file:

`supabase/migrations/20261226_guest_leaderboard.sql`

This creates `guest_players` and `guest_guesses`, enables row-level security, and adds the server-only `submit_guest_guess` function. Do not expose the Supabase service-role key in browser code. Keep `SUPABASE_SERVICE_ROLE_KEY` only in `.env.local` on the server.

Then restart the local app:

```powershell
npm.cmd run dev
```

Players choose a unique nickname (3–20 characters) on the home page. Scores are calculated and stored server-side. The public top-10 leaderboard is available on the home page. The current implementation is a lightweight guest system, not an anti-cheat identity system; add rate limiting and abuse protection before a public launch.


## Вход с потребителско име и парола (без Google)

В Supabase SQL Editor изпълни еднократно файла `supabase/migrations/20261226_username_password.sql`. След това играчите могат да създадат профил или да влязат с потребителско име и парола от началната страница. Паролите се хешират със scrypt на сървъра; в базата не се пазят в открит вид. Съществуващите псевдоними, създадени преди тази миграция, нямат парола — за тях трябва да се създаде нов профил с друго потребителско име. Администраторският вход остава отделен на `/login`.


## Вход с потребителско име и парола (без Google)

В Supabase SQL Editor изпълни еднократно файла `supabase/migrations/20261226_username_password.sql`. След това играчите могат да създадат профил или да влязат с потребителско име и парола от началната страница. Паролите се хешират със scrypt на сървъра; в базата не се пазят в открит вид. Съществуващите псевдоними, създадени преди тази миграция, нямат парола. Ако профилът още е зареден в браузъра, собственикът може да добави парола от панела на играча и да запази точките си; ако токенът е изгубен, трябва да се създаде нов профил. Администраторският вход остава отделен на `/login`.


## Галерия с минимум 5 снимки

Преди да използваш тази версия, изпълни `supabase/migrations/20261226_listing_galleries.sql` в Supabase SQL Editor. В администраторския панел добави поне 5 директни HTTPS/HTTP URL адреса на снимки (по един на ред) и натисни „Запази галерията“. Публикуването е блокирано за обяви с под 5 снимки. Линкът към оригиналната обява не се изпраща към браузъра преди успешен отговор; след проверка на прогнозата се показва в резултата.

## Обновяване на старите галерии
В администраторския панел има бутон „Обнови старите галерии“. Той проверява обявите с под 5 снимки, отваря оригиналните страници в Mobile.bg / Auto.bg и записва намерените снимки в `image_urls`. Цените и статусите не се променят. Източникът може да ограничава автоматичните заявки; при такива обяви ще останат под 5 снимки и администраторът може да допълни URL адресите ръчно.

## Галерия
В играта основната снимка може да се отвори на цял екран. В галерията се сменят снимките със стрелките на екрана или клавишите ← / →, а Esc затваря прегледа. В администраторския панел има миниатюри и същия преглед на цял екран.
