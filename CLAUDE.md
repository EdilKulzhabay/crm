# CRM-система (crm)

Full-stack: Node.js/Express бэкенд + React.js фронтенд. MongoDB. Socket.io. JWT auth.

## Запуск

```bash
npm run dev       # Одновременно сервер (nodemon) + клиент (React)
npm run server    # Только бэкенд (nodemon index.js)
npm run client    # Только фронтенд (cd client && npm start)
npm start         # Только бэкенд (node index.js)
```

Бэкенд: порт из `.env`. Фронтенд: `client/` — Create React App, порт 3000.

## Бэкенд — структура

```
index.js                # Express app, MongoDB connect, Socket.io, все роуты
Controllers/            # Контроллеры (ES modules, .js)
Models/                 # Mongoose схемы
utils/
  checkAuth.js          # JWT middleware (Bearer)
  checkRole.js          # Проверка роли пользователя
  checkAuthAggregator.js
FireBase/               # Firebase Admin SDK
migrations/             # Одноразовые скрипты миграции
uploads/                # Загруженные файлы
addressImages/          # Фото адресов (создаётся автоматически)
telegram/               # Telegram bot
whatsApp/               # WhatsApp Web client (waWebClient.js)
paymentRoutes.js        # Роуты оплаты (ApiPay)
excelProcessor.js       # Обработка Excel-файлов
pushNotification.js     # Пуши для курьеров
pushNotificationClient.js # Пуши для клиентов
```

## Контроллеры

| Контроллер | Назначение |
|-----------|-----------|
| `UserController` | Пользователи CRM (менеджеры, операторы) |
| `ClientController` | Клиенты (физ/юр лица) |
| `CourierController` | Курьеры |
| `CourierAggregatorController` | Агрегаторы курьеров |
| `OrderController` | Заказы |
| `SubscriptionController` | Подписки клиентов |
| `DepartmentController` | Филиалы/отделы |
| `MobileController` | API для мобильных приложений |
| `NotificationController` | Push-уведомления |
| `AnalyticsController` | Аналитика и отчёты |
| `AquaMarketController` | Аква-маркет |
| `FaqController` | FAQ |
| `PaymentController` | Платежи |
| `PromoCodeController` | Промокоды |
| `InvoiceCounterController` | Счётчик инвойсов |
| `MobileAppSettingsController` | Настройки мобильных приложений |
| `BussinessCenterController` | Бизнес-центры |
| `ApiPayController` | Интеграция ApiPay |
| `PartnerController` | Авторизация приложения партнёров (tibetskaya_partner) |
| `PartnerManagementController` | CRM-страница «Партнёры»: список с аналитикой, блокировка, заявки на вывод (только суперадмин) |
| `DispatchPlanController` | ИИ-диспетчер (Mac mini): выдача заказов и курьеров, приём плана, просмотр плана. Заказы не назначает |
| `DeliveryPartnerController` / `DeliveryPartnerAdminController` | Кабинет партнёра по доставке (заказы его курьеров) / управление партнёрами и привязка курьеров (суперадмин) |

## Модели (Mongoose)

`Client`, `Order`, `Courier`, `CourierAggregator`, `User`, `Department`, `DepartmentHistory`, `Subscription`, `Notification`, `ClientNotificationLog`, `AquaMarket`, `AquaMarketHistory`, `PromoCode`, `Accessories`, `MobileAppSettings`, `Faq`, `InvoiceGlobalCounter`, `ClientPayment`, `ApiPayInvoice`, `Pickup`, `Queue`, `SupportContacts`, `CourierRestrictions`, `Partner`, `CarWash`, `CarWashUser`, `CarWashCoupon`, `CarWashCouponEngagement` (купон на мойку, см. раздел ниже), `DeliveryPartner` (партнёр по доставке, см. раздел ниже)

## Бэкенд — технологии

- `express` — HTTP сервер
- `mongoose` — MongoDB ODM
- `socket.io` — WebSocket (real-time обновления)
- `jsonwebtoken` — JWT (checkAuth middleware)
- `bcrypt` — хэширование паролей
- `firebase-admin` — отправка push-уведомлений
- `multer` — загрузка файлов
- `pdfkit` — генерация PDF
- `node-cron` / `node-schedule` — планировщик задач
- `nodemailer` — email-рассылка
- `axios` — внешние HTTP-запросы
- `expo-server-sdk` — Expo push-уведомления
- `moment-timezone` — работа с временными зонами (UTC+5)
- `concurrently` — параллельный запуск сервер+клиент

## Фронтенд (`client/`) — React.js

```
client/src/
  App.js              # Роутинг (react-router-dom), AuthContext
  AuthContext.js      # Контекст авторизации
  api.js              # Axios instance
  auth.hook.js        # useAuth хук
  routes.js           # Конфиг маршрутов
  Pages/              # Страницы (см. ниже)
  Components/         # Переиспользуемые компоненты
  customHooks/        # Кастомные хуки
  utils/              # Утилиты
```

### Страницы CRM (`client/src/Pages/`)

| Страница | Назначение |
|---------|-----------|
| `Login` | Вход в систему |
| `ClientList` / `ClientPage` / `AddClient` | Клиенты |
| `OrderList` / `OrderPage` / `AddOrder` / `AddOrder2` | Заказы |
| `CourierList` / `CourierPage` / `AddCourier` | Курьеры |
| `DepartmentList` / `DepartmentPage` / `AddDepartment` | Филиалы |
| `Analytics` / `SAAnalytics` / `Charts` | Аналитика |
| `DistributeOrders` / `TransferOrders` | Распределение заказов |
| `PromoCodeList` / `AddPromoCode` | Промокоды |
| `AquaMarket/*` | Аква-маркет |
| `Courier/*` | Детали курьера |
| `Department/*` | Детали филиала |
| `Admin/*` | Раздел администратора |
| `SuperAdmin/*` | Суперадмин |
| `PaymentPage` / `PaymentSuccess` / `PaymentError` | Оплата |
| `SendNotificationToClients` | Рассылка уведомлений |
| `Support` / `SupportChat` | Поддержка |
| `CompletedOrders` / `OrdersWholeList` / `AdditionalOrdersWholeList` | Сводки заказов |
| `CourierAggregatorPage` / `BusinessCenterCourierAggregatorPage` | Агрегаторы |

### Компоненты (`client/src/Components/`)

`Container`, `MyButton`, `MyInput`, `DataInput`, `Info`, `OrderInfo`, `MyNavigation`, `MySnackBar`, `PrivateRoute`, `ChooseClientModal`, `ChooseCourierModal`, `ChooseFranchiseeModal`, `ChooseCourierAggregatorModal`, `ConfirmDeleteModal`, `NotificationComponent`, `CourierActiveOrders`, `CourierDeliveredOrders`, `UpdateClientData`, `UpdateFranchiseeData`, `ChangePassword`, `LinkButton`, `Li`, `Li2`, `Div`

### Фронтенд — технологии

- `react-router-dom` — маршрутизация
- `axios` — HTTP
- `tailwindcss` — стили
- `socket.io-client` — WebSocket

## Переменные окружения (`.env`)

```
MONGOURL=           # MongoDB connection string
JWT_SECRET=         # JWT secret
PORT=               # Порт сервера
```

## Важно

- Заблокированные франчайзи (`User.role: "admin"`, `status` ≠ `"active"`) скрыты во всех списках CRM — `utils/franchiseeFilter.js` (`/getAllFranchisee`, `/searchFrinchisee`, `/getAllFranchiseeforChangeClientFranchisee`, аналитика по франчайзи, сводка цеха, отчёт по бутылям). Только «Управление франчайзи» может показать их (`includeBlocked`), чтобы разблокировать.
- ИИ-диспетчер (пробный режим, только просмотр): по команде «распредели заказы» Codex на Mac mini (инструкция — `dispatch-agent/AGENTS.md`) берёт `GET /dispatchAgent/snapshot` и присылает `POST /dispatchAgent/plan` с заголовком `x-api-key` (`DISPATCH_AGENT_API_KEY` в `.env`). План хранится 30 дней (`DispatchPlan`), проверка — `utils/dispatchPlan.js`. ИИ видит все недоставленные заказы и может предлагать передачу между курьерами, кроме текущей остановки (`CourierAggregator.order`). Имена, телефоны и адреса агенту не отдаём (`utils/dispatchSnapshot.js`). Страница `/aggregatorAction2` — только суперадмин; ссылок на неё в CRM намеренно нет, не добавлять.
- `PaymentSession.js` — управление сессиями оплаты
- `updateOrderCoordinates.js` — обновление координат заказов
- `cleanup_duplicates.js` — очистка дубликатов
- `accessoriesImages/` — изображения аксессуаров
- Telegram и WhatsApp интеграции для уведомлений оператора
- `pdfTitle.png` / `pdfEnd.png` — шапка/подвал для генерируемых PDF
- Технические работы в клиентском приложении: `MobileAppSettings.maintenanceEnabled` / `maintenanceMessage`; CRM суперадмин → «Версия приложения» (`/setMaintenanceSettings`); приложение читает открытый `GET /getMaintenanceStatusMobile` при запуске, возврате в приложение и каждые 5 мин (пока модалка открыта — каждую минуту), модалка `src/components/MaintenanceModal.tsx` не закрывается вручную.

## Коды входа (OTP)

- Клиенты (регистрация `/sendMail`, восстановление пароля, вход `/sendLoginOtp`), партнёры и курьеры (регистрация `courierAggregatorSendCode`, назначение `courier-register`): все контроллеры шлют код через `utils/sendOtpCode.js#sendOtpCode` — **сразу пользователю в WhatsApp** через Cloud API Meta (`whatsApp/sendMetaOtp.js`, шаблон категории Authentication `otp_code`: код в body и в кнопке «Копировать код» `index 0`). Meta не приняла сообщение — в Telegram код не дублируется, клиенту 500 «Не удалось отправить код», причина в логе `[OTP Meta]`.
- Аварийный возврат к старой схеме: `OTP_PROVIDER=telegram` — код уходит в Telegram-группу операторов (`telegram/sendOtpCode.js#sendTelegramOtp`, env `TELEGRAM_BOT_TOKEN_SUPPORT` + `TELEGRAM_OTP_CHAT_ID`), оператор пересылает его вручную.
- Env Meta: `META_WA_ACCESS_TOKEN` (постоянный токен системного пользователя), `META_WA_PHONE_NUMBER_ID` (`1563645260161744`), необязательно `META_WA_OTP_TEMPLATE_NAME` (`otp_code`), `META_WA_OTP_TEMPLATE_LANG` (`ru`), `META_WA_GRAPH_VERSION` (`v23.0`). Отправка платная: в WhatsApp Manager должна быть платёжная карта.
- edna (`utils/edna.js#sendWhatsAppOtp`) для кодов не используется. Коды никуда, кроме WhatsApp пользователя, не дублируются (чат проверки курьеров `TELEGRAM_VERIFICATION_CHAT_ID` больше не получает код регистрации).
- Тесты: `npm run test:partner` (`utils/__tests__/sendOtpCode.test.js`, `sendMetaOtp.test.js`).

## Сессии клиентского приложения (`utils/clientSessions.js`, `utils/checkAuth.js`)

- Вход/регистрация (`clientRegister`, `clientLogin`, вход по OTP) → `issueClientSession`: access (`SecretKey`) и refresh (`SecretKeyRefresh`) по 30 дней, у каждого токена свой `jti`. Сессия на устройство в `Client.refreshSessions` (только SHA-256 хэш, до 10 устройств — вытесняется давно не использованная), `refreshSessionsVersion` — оптимистичная блокировка.
- `POST /refreshToken {refreshToken}` → новая пара, refresh одноразовый. Повтор со старым токеном принимается 2 мин после ротации (потерянный ответ), окно не продлевается. Отказ — 401 `code: REFRESH_INVALID`; не-`active` клиенту не выдаётся. Устаревший одиночный `Client.refreshToken` (до сессий) принимается один раз и становится сессией.
- `POST /logOutClient {refreshToken}` отзывает только сессию этого токена (клиента не удаляет). Удаление аккаунта очищает все сессии.
- `checkAuth`: ошибки авторизации — по-прежнему 403 «Нет доступа» (на 403 CRM уводит на вход), плюс `code`: `TOKEN_MISSING` / `TOKEN_EXPIRED` / `TOKEN_INVALID` / `USER_NOT_FOUND`. Сбой базы при поиске пользователя — 500. Причины отказа — в лог (`console.warn`).
- Тесты: `npm run test:partner` (`clientSessions*.test.js`, `checkAuth.test.js`).

## VoIP-звонки клиент ↔ курьер (`calls/`)

WebRTC P2P, сигналинг через Socket.io namespace `/calls`, TURN — coturn на этом же сервере (`deploy/coturn/turnserver.conf.example`).

- Подключение: `io(`${API}/calls`, { auth: { token: <access JWT>, deviceId?: <id установки приложения> } })`. Токены: клиент `{ client }`, курьер `{ _id, role: "courier" }` (CourierAggregator). Без валидного токена — `connect_error: UNAUTHORIZED`.
- Клиент → сервер (с ack `{ ok, data } | { ok: false, error: { code, message } }`): `call:invite {orderId}`, `call:accept {callId}`, `call:reject {callId}`, `call:end {callId}`, `call:signal {callId, kind: offer|answer|ice, payload}` (только в принятом звонке).
- Сервер → клиент: `call:incoming {callId, orderId, caller}`, `call:accepted {callId}`, `call:signal`, `call:ended {callId, status, reason, durationSec}`, `call:resume` (после переподключения).
- `GET /calls/ice-servers` (Bearer) — STUN/TURN с временной учёткой (HMAC, TTL 4 ч).
- Правило доступа (`callPolicy.js`): только клиент и назначенный курьер заказа; от назначения курьера до 30 мин после `deliveredTime`; не для `cancelled`.
- Живое состояние — в памяти процесса (один инстанс). При кластеризации нужен Redis + `@socket.io/redis-adapter`.
- Env: `TURN_SECRET` (= `static-auth-secret` coturn), `TURN_URLS`, `STUN_URLS` (через запятую).
- Пуши о входящем (`calls/push/`): при каждом `invite` вызываемому уходит VoIP-пуш APNs (iOS, PushKit → CallKit) и high-priority FCM data (Android, `type: incoming_call`); неотвеченный звонок шлёт на Android `type: call_ended`. На iOS отмену не шлём — любой VoIP-пуш обязан показать CallKit. `callUuid` = `callIdToUuid(callId)`.
- Токены устройств: `POST /calls/push-token {platform: ios|android, token, apnsEnvironment: sandbox|production}`, `DELETE /calls/push-token {token}` (Bearer), коллекция `CallPushToken` (до 5 устройств на участника, протухшие удаляются по ответу APNs/FCM).
- Env пушей: `APNS_KEY_PATH` (.p8, тип «Apple Push Notifications service»), `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID_CLIENT` (com.tibetskayaclientapp), `APNS_BUNDLE_ID_COURIER` (com.tibetskayacourier2.app), `COURIER_FIREBASE_SERVICE_ACCOUNT_PATH` (проект courier-74d57), `CLIENT_FIREBASE_SERVICE_ACCOUNT_PATH` (необязательно: по умолчанию используется firebase-приложение `client-app`). Не заданный канал отключается с предупреждением в логе.
- Звонок на устройство заказа: клиентское приложение передаёт `deviceId` (UUID установки) при создании заказа (`Order.clientDeviceId`, в т.ч. в `pendingOrderDraft` ApiPay), в `POST /calls/push-token` и в `auth` сокета. Входящий, пуши и все события звонка идут только на это устройство (комната `client:<id>:device:<deviceId>`), принять звонок с другого устройства аккаунта нельзя. Нет `clientDeviceId` (заказ из CRM / старое приложение) или устройство уже не в аккаунте (нет push-токена и сокета) — звонок на все устройства, как раньше.
- Тесты: `npm run test:calls`.

## Партнёры (`PartnerController`, `PartnerProgramController`, приложение `tibetskaya_partner`)

- Программа: клиент регистрируется в клиентском приложении с кодом партнёра (`Partner.referralCode`, поле «Реферальный код») → клиенту ставка партнёра `Partner.clientSignupBonus` (по умолчанию 200 ₸) на `Client.balance`, партнёру — его индивидуальная ставка `Partner.registrationBonus` на `Partner.balance` (`MobileController.clientRegister` → `utils/partnerLedger.js#applyPartnerReferralBonus`). У клиента ставится `referredByPartner`. Свой код партнёр использовать не может (сверка по телефону).
- Бонус за заказы: партнёру его ставки `Partner.bottleBonus19` за бутыль 18,9 л (`b19`) и `bottleBonus12` за бутыль 12,5 л (`b12`) доставленного заказа его клиента (`orderBottleBonus(products, rates)`, ставки читаются на момент доставки) — `utils/partnerLedger.js#applyPartnerOrderBonus(orderId)`, вызывается рядом с `applyReferrerBonusOnFirstDeliveredOrder` во всех трёх местах доставки (`OrderController`, `CourierController`, `CourierAggregatorController`). Один раз на заказ (уникальный индекс `order + type`), количества перечитываются из БД на момент доставки.
- Ставки партнёра (`Models/Partner.js#partnerRates`): `registrationBonus` (по умолчанию 200 ₸), `bottleBonus19` (200 ₸), `bottleBonus12` (100 ₸), `clientSignupBonus` — бонус клиенту при регистрации по коду / привязке в CRM (200 ₸); у партнёров без полей — значения по умолчанию (`DEFAULT_PARTNER_RATES`). Задаются суперадмином в карточке партнёра (`client/src/Components/Partners/PartnerRates.js` → `POST /setPartnerRatesAdmin {partnerId, registrationBonus, bottleBonus19, bottleBonus12, clientSignupBonus, changedBy, reason}`, все четыре обязательны, целые 0–100000; 0 — не начислять). Действуют для следующих регистраций и доставок, начисленное не пересчитывается. Приложение получает их в `partnerData` и показывает на главной, экране приглашения, карточке клиента и в условиях.
- Смена кода приглашения: карточка партнёра в CRM (`client/src/Components/Partners/PartnerReferralCode.js`) → `POST /setPartnerReferralCodeAdmin {partnerId, referralCode, changedBy, reason}` (`requireSuperAdmin`). Формат как у регистрации — 12 латинских букв и/или цифр (сгенерированные коды — только буквы), нормализуется в `XXXX-XXXX-XXXX`; код должен быть свободен у клиентов и других партнёров (409 «Такой код уже занят»). Старый код сразу перестаёт работать, привязанные клиенты (`referredByPartner`) и начисления не меняются.
- Журнал: `PartnerTransaction` (`referral_bonus` +ставка / `order_bonus` +бутыли × ставки / `withdrawal` −сумма, статусы `completed`/`pending`/`paid`/`rejected`). Бонус за клиента — не более одного раза (уникальный индекс).
- Вывод как у курьеров: `POST /requestPartnerWithdrawal {amount, requestId}` — требует реквизиты (`/updatePartnerCardData {accountNumber, IIN, fullName}`), сумма **сразу списывается** с баланса (у партнёров нет страницы в CRM для ручного списания), заявка `pending`, сообщение в Telegram (`telegram/sendPartnerWithdraw.js`, env `TELEGRAM_BOT_TOKEN_SUPPORT` + `TELEGRAM_PARTNER_WITHDRAW_CHAT_ID` или `TELEGRAM_WITHDRAW_CHAT_ID`). Повтор с тем же `requestId` не списывает второй раз. Минимум 5000 ₸ (`PARTNER_MIN_WITHDRAWAL`); комиссия 2,5%, не меньше 200 ₸, округление вверх (`withdrawalFee`) — списывается вся сумма, к переводу `payoutAmount = сумма − fee`. Заявки обрабатываются в CRM (страница «Партнёры»): «выплачено» / «отклонено» (возврат всей суммы).
- Данные для приложения: `/getPartnerDataMobile` (профиль, баланс, реквизиты), `/getPartnerClients`, `/getPartnerTransactions` — все за `checkAuthPartner`, партнёр только из токена.
- Вход/регистрация как у клиента, код — в Telegram-группу операторов (см. «Коды входа (OTP)»): `/sendPartnerRegisterOtp` → `/partnerCodeConfirm` → `/partnerRegister`; вход `/sendPartnerLoginOtp` → `/partnerLoginOtp`.
- Токен партнёра подписан ключом, производным от `SecretKey` (`utils/partnerToken.js`) — не проходит `checkAuth`/`checkAuthAggregator`, и наоборот.
- OTP: `utils/phoneOtpStore.js` — TTL 5 мин, cooldown 60 с (отдельно для входа и регистрации), 5 попыток на код и не более 10 неверных вводов на телефон в час; в памяти процесса.
- Ритм заказов клиентов партнёров (`utils/partnerClientActivity.js`): интервал = среднее двух промежутков между последними тремя доставленными заказами (`Order.date.d`), с округлением вверх. Клиент «перестал заказывать», если с последнего заказа прошло больше интервала и нет заказа в работе. Cron `utils/partnerLapseCheck.js` (11:00 Asia/Almaty) шлёт партнёру push один раз на перерыв (`Client.partnerLapseNotifiedDay`). Тот же расчёт отдаётся в `/getPartnerClients` (`lastOrderDay`, `intervalDays`, `isLapsed`). Индекс `Order { client: 1, "date.d": -1 }`.
- CRM, страница клиента (только `superAdmin`, `utils/requireSuperAdmin.js`): блок «Партнёр» (`client/src/Components/ClientPartnerBinding.js`) — `/searchPartnersAdmin`, `/getClientPartnerAdmin`, `/setClientPartner {clientId, partnerId|null}`. Привязка начисляет бонусы как регистрация по коду (`applyPartnerBindingBonuses`).
- Проверка партнёра: `Partner.verification {status: waiting|verified|denied, message}`; без поля (партнёры до введения) = `waiting`. Решение — суперадмин в CRM (`/setPartnerVerificationAdmin`, страница «Партнёры»), партнёру push `type: verification`. До `verified`: приложение показывает только экран ожидания, сервер отдаёт лишь профиль и push-токены (`utils/requireVerifiedPartner.js` на клиентах, истории, реквизитах и выводе), код партнёра не принимается при регистрации клиента.
- «Ушедший» клиент (`isChurned` в `/getPartnerClients`): с последнего заказа прошло больше `CHURN_INTERVAL_MULTIPLIER` (3) обычных интервалов. Партнёр может убрать его из списка — `/hidePartnerClient {clientId}` (сервер сам проверяет `isChurned`), в `Client.partnerHiddenOrderDay` запоминается день последнего заказа. Привязка и начисления не меняются (оферта, п. 4.8); новый заказ возвращает клиента в список (`isHiddenFromPartner`).
- Удаление аккаунта: `/deletePartnerAccount` → `Partner.status = "deleted"`, `deletedAt`, push-токены очищаются. Данные не стираются. `checkAuthPartner` отвечает 401 (приложение выходит на всех устройствах), вход и повторная регистрация с этим номером запрещены. Восстановить может суперадмин (`active`); ставить `deleted` из CRM нельзя (`ADMIN_SETTABLE_PARTNER_STATUSES`).
- Вход без кода (тестовый аккаунт для проверки App Store / Google Play): номера из env `PARTNER_LOGIN_WITHOUT_OTP_PHONES` (через запятую, `7XXXXXXXXXX`; по умолчанию `77006837203`, пустая строка — выключено). `/sendPartnerLoginOtp` для них сразу отдаёт `{ accessToken, partnerData }` без WhatsApp, приложение входит без экрана кода. Только вход в существующий активный аккаунт.
- Уведомление партнёру от администратора (без страницы в CRM): `POST /sendPartnerNotificationAdmin {partnerId, title, body, changedBy, reason}` — `checkAuth` + `requireSuperAdmin`, только активному партнёру, push `data.type: admin_message`. Ответ `{ success, sent }` — на сколько устройств принято (0 — нет устройств с уведомлениями).
- Документы партнёра (оферта, политика конфиденциальности) — на сайте `tibetskaya/client`: `/partnerOffer`, `/partnerPrivacyPolicy`.
- Тесты: `npm run test:partner`.

## Счета юрлиц и сверка с выпиской ForteBusiness

- Счёт: клиентское приложение → `POST /generateInvoicePdfMobile` (`checkAuth`, клиент только из токена) → PDF + документ `Invoice` (снимок количества, цен, `buyerBin` = `Client.bin` или 12 цифр из `invoiceLegalData`). В PDF строка «Назначение платежа: Оплата по счёту № N». В ответе `invoiceId` и `total`.
- Аренда возвратной тары: в запросе `rent19` / `rent12` (шт., необязательно — старые версии приложения не присылают). Цена одна для всех — `utils/invoiceRental.js#RENTAL_PRICES` (18,9 л — 3500 ₸, 12,5 л — 2500 ₸; в приложении та же константа `RENTAL_PRICES` в `BusinessInvoice.tsx`). В `Invoice` снимок `rent19/rent12/rentPrice19/rentPrice12`, `total` = вода + аренда. При оплате аренда только фиксируется: `coupon` получает бутыли воды, `balance` — оплату минус сумму аренды.
- Зачисление — только `utils/invoicePayment.js#applyInvoicePayment`: атомарно `issued → paid`, затем `$inc` клиенту, затем `creditApplied: true` (без транзакций; `paid` + `creditApplied: false` = сбой между шагами, CRM показывает). `coupon` → `paidBootlesFor19/12` из счёта (+ переплата на `balance`), `balance` → вся сумма в тенге. Недоплата и `fakt` автоматически не зачисляются (`REVIEW`); менеджер может подтвердить `fakt` без зачисления. Пишет `ClientOperationLog`, `ClientPayment` (`sessionOrderId: INV-<номер>`, в истории «Оплата по счёту»), push `balanceTopUpSuccess`.
- Выписка: `utils/forteBusiness.js` (fincore, только чтение). Шлюз требует заголовок `X-Gravitee-Api-Key`, токен 10 мин, даты `dd.mm.yyyy`, страницы с 0. `utils/bankStatementSync.js`: cron каждый час в :55 по Алматы (`startBankStatementSync` в `server.listen`), читает выписку только за сегодня (`getTodayPeriod`; запуск в 23:55 закрывает сутки). Кнопка суперадмина «Сверить с выпиской сейчас» добирает пропущенное: от последней сохранённой операции минус 5 дней, не дальше 31 дня (`getSyncPeriod`, `todayOnly: false`), операции в `BankTransaction` (уникальный `bankRef`), правила сопоставления — `utils/invoiceMatching.js` (номер счёта из назначения + совпадение БИН; без номера — единственный неоплаченный счёт этого БИН на ту же сумму). Одна операция закрывает максимум один счёт (`Invoice.paymentRef` уникален, `forte:<id>`).
- CRM: карточка клиента — поле «БИН/ИИН покупателя» и список счетов (кнопки «Оплачен» / «Отменить», суперадмин и франчайзи своих клиентов); суперадмин → «Счета юрлиц и поступления ForteBank» (`/superAdminInvoices`): разбор «Требует проверки», «Сверить с выпиской сейчас».
- Оплаты по счетам (`ClientPayment.sessionOrderId` `INV-…`) не входят в «Историю по платежам» (`/superAdminPayments`) — они на отдельной странице суперадмина `/superAdminInvoicePayments` (тот же компонент `SuperAdminPayments` с `source="invoice"`; `/getClientPaymentsForSuperAdmin {source: online|invoice}`, по умолчанию `online`).
- Эндпоинты: `/getInvoices`, `/confirmInvoicePayment`, `/cancelInvoice` (`checkAuth`, доступ по `Invoice.franchisee`); `/getBankTransactionsAdmin`, `/resolveBankTransactionAdmin`, `/syncBankStatementAdmin` (`requireSuperAdmin`); `/checkInvoicePaymentMobile` (клиент; только статус счетов из базы, банк не опрашивает; кнопки в приложении нет — эндпоинт оставлен для старых версий, итог — `utils/invoicePaymentCheck.js`).
- Env: `FORTE_BUSINESS_CLIENT_ID`, `FORTE_BUSINESS_CLIENT_SECRET`, `FORTE_BUSINESS_API_KEY`, `FORTE_BUSINESS_ACCOUNT` (р/с), необязательно `FORTE_BUSINESS_BASE_URL`. Не заданы — сверка выключена, ручное подтверждение работает.
- Тесты: `npm run test:partner` (`invoiceMatching`, `invoicePayment`, `forteBusiness`, `bankStatementSync`).

## Купон на автомойку (`CarWashController`, `CarWashAdminController`, `utils/carWashCoupon.js`)

- Выдача: за каждый доставленный заказ клиенту — купон −20% (`CAR_WASH_COUPON_DISCOUNT_PERCENT`) на 72 часа (`CAR_WASH_COUPON_TTL_MS`), код из 12 латинских букв `XXXX-XXXX-XXXX` (`crypto.randomInt`). `issueCarWashCoupon(orderId)` вызывается рядом с `applyPartnerOrderBonus` во всех трёх местах доставки (`OrderController`, `CourierController`, `CourierAggregatorController`); один купон на заказ (уникальный индекс `CarWashCoupon.order`); не выдаётся, пока нет ни одной активной мойки; никогда не бросает.
- Купонов может быть несколько, скидки не складываются: одна мойка = один код. Статусы `active`/`used`; «истёк» = `active` с `expiresAt` в прошлом (без cron).
- Погашение: сотрудник мойки вводит код в кабинете → `POST /redeemCarWashCoupon {code}` → купон сразу гасится атомарным `findOneAndUpdate` (без подтверждения клиентом). Ошибки с `code`: `INVALID_CODE` 400, `NOT_FOUND` 404, `USED` 409, `EXPIRED` 410. Не больше 10 неверных кодов за 15 мин на сотрудника (`utils/attemptLimiter.js`, в памяти процесса), 5 неверных входов за 15 мин на телефон. После успешного погашения в Telegram-группу уходит сообщение с мойкой, сотрудником и клиентом (`telegram/sendCarWashRedemption.js`, env `TELEGRAM_BOT_TOKEN_SUPPORT` + `TELEGRAM_CAR_WASH_CHAT_ID`); отправка не задерживает ответ, ошибки только в лог.
- Пуши клиенту: в `CourierAggregatorController` купон выдаётся до пуша «Доставлено», и к тексту дописывается `buildCarWashCouponPushText` (только если купон выдан сейчас и `Client.appVersion` ≥ 2.2.0 — `clientAppSupportsCarWashCoupon`; тихий пуш о погашении — тоже только им). После погашения клиенту уходит data-only пуш `newStatus: "carWashCouponUsed", couponId` (`pushClientCarWashCouponUsed`, без баннера) — приложение растворяет купон; сбой пуша не влияет на погашение и Telegram.
- Статистика: `POST /trackCarWashCouponEvent {event: "buttonClick" | "screenView"}` (клиент из токена) → `CarWashCouponEngagement` (одна запись на клиента, `$inc` счётчиков). `/getCarWashCouponStatsAdmin` → `{ clickedClients, screenViews }` за всё время: число клиентов, нажавших кнопку, — на главной суперадмина рядом с «Автомойки», всего просмотров экрана с кодом — на `/superAdminCarWashes`.
- Модели: `CarWash` (точка: название, адрес, город, телефон, `mapUrl` — ссылка 2ГИС, только домены 2ГИС через `utils/twoGisUrl.js`; в приложении адрес открывает её; `active`/`blocked`), `CarWashUser` (сотрудник точки, логин — `phoneNormalized`, bcrypt-пароль с `select: false`), `CarWashCoupon` (снимки `carWashName`, `usedByName` на момент погашения). Мойки и сотрудники не удаляются, а блокируются.
- Кабинет мойки — в CRM: `/carWashLogin` → `/carWash` (`client/src/Pages/CarWash/*`, свой axios `client/src/carWashApi.js`, токен `carWashToken` в localStorage). Только ввод кода и последние 50 погашений точки. Токен подписан ключом, производным от `SecretKey` (`utils/carWashToken.js`), не проходит `checkAuth` и наоборот; middleware `utils/checkAuthCarWash.js` (401 — нет сессии, 403 — сотрудник или мойка заблокированы).
- Эндпоинты кабинета: `/carWashLogin {phone, password}`, `/getCarWashMe`, `/redeemCarWashCoupon`, `/getCarWashRedemptions` (`checkAuthCarWash`).
- Клиентское приложение: `/getCarWashCouponsMobile` (`checkAuth` + `checkRole(["client"])`, клиент из токена) → `{ coupons: действующие, carWashes: активные }`.
- CRM, суперадмин → «Автомойки» (`/superAdminCarWashes`): мойки, сотрудники (создание, пароль, блокировка), история погашений с фильтром по мойке и периоду. Эндпоинты `/getCarWashesAdmin`, `/saveCarWashAdmin`, `/setCarWashStatusAdmin`, `/saveCarWashUserAdmin`, `/setCarWashUserStatusAdmin`, `/getCarWashCouponsAdmin` (`requireSuperAdmin`).
- Тесты: `npm run test:partner` (`utils/__tests__/carWashCoupon.test.js`, `Controllers/__tests__/carWashController.test.js`).

## Партнёры по доставке (`DeliveryPartnerController`, `DeliveryPartnerAdminController`)

- Не путать с `Partner` (реферальные партнёры). Партнёр по доставке — компания, чьи курьеры-агрегаторы возят заказы; видит в кабинете CRM только заказы своих курьеров.
- Модель `DeliveryPartner` (название, телефон-логин `phoneNormalized`, bcrypt-пароль `select: false`, `active`/`blocked`). Не удаляется, а блокируется. Курьер: `CourierAggregator.deliveryPartner` (не больше одного партнёра) и `deliveryPartnerLinkedAt`.
- Партнёр видит все заказы своих курьеров за всё время, в т.ч. до привязки (`deliveryPartnerLinkedAt` только для CRM). Отвязанный курьер пропадает из кабинета вместе с заказами. Заказы, с которых курьера сняли (`courierAggregator = null`), партнёр не видит.
- Данные клиента партнёру не отдаются: только дата/время, статус, курьер, `address.actual`, бутыли, сумма, время доставки (`utils/deliveryPartnerOrders.js#toPartnerOrder`, projection `PARTNER_ORDER_FIELDS`).
- Кабинет: `/deliveryPartnerLogin` → `/deliveryPartner` (`client/src/Pages/DeliveryPartner/*`, свой axios `client/src/deliveryPartnerApi.js`, токен `deliveryPartnerToken` в localStorage). Вкладки «В работе» (`awaitingOrder`/`onTheWay`, обновление раз в минуту) и «История» (по умолчанию — заказы на сегодня; кнопки «Сегодня» / «Все заказы», период — необязательный фильтр; постраничная навигация по 100, число страниц — из `summary.orders`; итоги по доставленным, фильтр по курьеру, «Скачать Excel» — до 5000 строк).
- Токен подписан ключом, производным от `SecretKey` (`utils/deliveryPartnerToken.js`), не проходит `checkAuth`/`checkAuthAggregator`/`checkAuthCarWash` и наоборот; middleware `utils/checkAuthDeliveryPartner.js` (401 — нет сессии, 403 — заблокирован). Вход: 5 неверных попыток за 15 мин на телефон.
- Эндпоинты кабинета: `/deliveryPartnerLogin {phone, password}`, `/getDeliveryPartnerMe` (профиль + курьеры), `/getDeliveryPartnerOrders {scope: active|history, startDate?, endDate?, courierId?, page?, export?}`.
- CRM, суперадмин → «Партнёры по доставке» (`/superAdminDeliveryPartners`): `/getDeliveryPartnersAdmin`, `/saveDeliveryPartnerAdmin`, `/setDeliveryPartnerStatusAdmin`, `/searchCouriersForDeliveryPartnerAdmin {query}`, `/setCourierDeliveryPartnerAdmin {courierId, deliveryPartnerId|null}` (`requireSuperAdmin`). `/updateCourierAggregatorData` поля `deliveryPartner*` менять не даёт.
- Индексы: `Order { courierAggregator: 1, "date.d": -1 }`, `CourierAggregator { deliveryPartner: 1 }`.
- Тесты: `npm run test:partner` (`Controllers/__tests__/deliveryPartnerController.test.js`).

## Бутыли: цех ↔ франчайзи (`DepartmentController`, `utils/departmentBottles.js`, `utils/departmentBottleLedger.js`)

- Франчайзи — `User` с `role: "admin"`. `User.b12kol` / `b19kol` — «доступно к получению»: сколько полных бутылей 12,5 / 18,9 л он ещё может забрать в цехе; **может быть < 0** (выдали больше лимита — не блокируется, а помечается). Остатки на руках — `User.fullBottles` / `emptyBottles {b12, b19}`, брак за всё время — `User.defective {b12, b19}`.
- `DepartmentHistory.operation` (правила — `utils/departmentBottles.js#franchiseeDeltaFor`):
  - `give` — цех отпустил полные: лимит −N, полные +N. Если лимит после операции < 0 — `overLimit: true`.
  - `receive` — цех принял пустые: лимит +N, пустые −N.
  - `defect` — цех принял брак (бутыль остаётся в цехе): лимит −N, пустые −N, `defective` +N.
  - `adjustment` — суперадмин: лимит ±N с обязательной причиной (`comment`), остатки не меняются. Так учитывается «мы должны франчайзи»: курьеры продали его бутыли, деньги ушли админу.
  - Каждая запись хранит `limitAfter` (снимок лимита после операции), `department` (сотрудник цеха) или `author` (суперадмин).
- Запись и откат — только через `bottleLedger` (`utils/departmentBottleLedger.js`): атомарный `$inc` франчайзи, затем запись в истории; не создалась — `$inc` откатывается. Удаление: `findOneAndDelete` первым шагом (повтор → 404), затем обратный `$inc`; не прошёл — запись возвращается. Без транзакций.
- Эндпоинты:
  - `POST /departmentAction {franchisee, data: {b12kol, b19kol}}` — активный сотрудник цеха (`requireDepartment`); `give`/`receive` по `Department.receiving`, не из запроса. Ответ `{overLimit, limitAfter}`.
  - `POST /departmentDefect {franchisee, data}` — приёмщик (`receiving: true`) или суперадмин (`requireDepartmentOrSuperAdmin`).
  - `POST /setFranchiseeBottleLimit {franchisee, expected, target, comment?}` — суперадмин вводит итоговое значение (форма в карточке франчайзи). Пишется как `adjustment` на разницу `target − expected` с причиной «Установлено вручную: было → стало». `expected` — что видел суперадмин; если лимит с тех пор изменился — 409, ничего не меняется (`expectedLimitGuard`, 0 совпадает и с отсутствующим полем).
  - `POST /adjustFranchiseeBottleLimit {franchisee, data (со знаком), comment}` — суперадмин, ±N; из CRM больше не вызывается. `/updateFranchiseeDataB` лимит не меняет.
  - `POST /deleteDepartmentHistory {id}` — приёмщик удаляет `receive`/`defect`, выдающий — `give`, суперадмин — любые (`deletableOperationsFor`).
  - Отчёты (`/getDepartmentInfo`, `/getDepartmentInfoFranchisee`, `/getDepartmentHistory {status: all|receiving|giving|defect|adjustment}`) — суперадмин. Итоги `totalGiven/Received/Defect/AdjustmentB12/B19` (`departmentTotalsGroup`), в аналитике `totalTookAwayB12/B19`.
- Количества: целые 0…100000, хотя бы одно > 0 (корректировка — со знаком, ≠ 0), причина до 500 символов; иначе 400.
- Миграция старых данных: `migrations/merge_bottle_limit_fields.js` (`--dry-run`): `b121kol` → `b12kol` (9999 → 0), `b191kol + b197kol` → `b19kol`, `DepartmentHistory.type` → `operation`. Перед запуском — `mongodump` коллекций `users` и `departmenthistories`; старый бэкенд остановить (иначе он запишет старые поля обратно). Повторный запуск безопасен.
- CRM: ввод — `client/src/Components/DepartmentBottleInputs.js` (подсказка «сверх лимита»), запись истории — `BottleHistoryItem.js`, корректировка в карточке франчайзи — `FranchiseeBottleAdjustment.js`; брак — блок на странице «Принять бутыли».
- Тесты: `npm run test:partner` (`utils/__tests__/departmentBottles.test.js`, `departmentBottleLedger.test.js`, `requireDepartmentAccess.test.js`).

## Приложение Franchisee: сессия и склад аквамаркета (`FAMobileController`)

- Авторизация — `utils/franchiseeAppAuth.js`: токен `{_id}` на 90 дней, продлевается при каждом запуске (`/getFranchiseeData`, `/getAquaMarketDataMobile` возвращают новый `token`). 401 `TOKEN_MISSING|TOKEN_EXPIRED|TOKEN_INVALID|USER_NOT_FOUND` и 403 `ACCOUNT_BLOCKED|WRONG_ROLE` — приложение выходит (`Franchisee/src/utils/session.ts`); остальные ошибки и отсутствие сети сессию не трогают. В приложение франчайзи пускается только `role: "admin"` со `status: "active"`. Внутренние ошибки (500) наружу не отдаются.
- Склад (`utils/aquaMarketStock.js`): количества — целые 0…100000; списание `full`/`empty` и `User.fullBottles` — атомарным `findOneAndUpdate` с `$gte` (параллельные запросы не уводят в минус). Сбой обновления курьера откатывает склад; сбой записи истории только логируется.
- Самовывоз Kaspi: `/createAquaMarketPickupQr` пишет `ApiPayInvoice.aquaMarket`; `/completeAquaMarketPickup {paymentType: "kaspi", invoiceId}` проверяет счёт этого аквамаркета в ApiPay, сумму берёт из счёта и помечает `pickupApplied` (повтор — 409). Наличные — сумма от сотрудника, только проверка формата.
- Тесты: `npm run test:partner` (`franchiseeAppAuth.test.js`, `aquaMarketStock.test.js`).

## Реализованные бутыли (этап 3)
- Курьер закрывает заказ → `completeOrderCourierAggregator` списывает доставленное из FIFO `bottleQueue`, увеличивает `AquaMarket.realized` и пишет по каждому аквамаркету запись `AquaMarketHistory` с `actionType: "realized"` (`order`, `courierAggregator`, `franchisee`, `bottles`). Логика — `utils/realizedBottles.js`. Сбой записи истории только логируется: заказ уже закрыт.
- Записи `realized` исключены из общих списков и графиков истории аквамаркета (`getAquaMarketBottleHistory`, аналитика франчайзи в приложении, история в CRM) — там суммируются все записи подряд.
- Подсказка суперадмину перед корректировкой лимита: `POST /getFranchiseeRealizationHint {franchisee, startDate?, endDate?}` (суперадмин). Без дат период — с последней корректировки (`DepartmentHistory.operation = adjustment`, начало исключительное), если её нет — за всё время. Возвращает реализованные, выдачу курьерам, возврат полных и сданные пустые (пустые = при выдаче + при приёме). Лимит сам не меняется — суперадмин подставляет числа в форму корректировки (`FranchiseeRealizationHint` в CRM).
- Старые закрытые заказы записей `realized` не имеют: подсказка за прошлые периоды будет занижена.

## Отчёт по бутылям за период (этап 4)
- Чистая логика — `utils/bottleReport.js` (период, пайплайны, сборка ответа), загрузка из базы — `utils/bottleReportLoader.js`. Период — дни Алматы ГГГГ-ММ-ДД, не больше 366 дней.
- `POST /getBottleReport {startDate, endDate}` (суперадмин) — все франчайзи; страница CRM `/bottleReport` (ссылки со «Сводных данных цеха» и списка сотрудников цеха).
- `GET /getFranchiseeBottleReportMobile?from&to` (токен франчайзи) — только свой франчайзи; блок на экране «Аналитика» приложения Franchisee.
- По франчайзи (DepartmentHistory): отпущено, принято, брак, корректировки, выдачи сверх лимита; остатки — лимит, полные/пустые на руках, брак всего.
- По аквамаркету (AquaMarketHistory): курьерам отдано, пустые от курьеров (при выдаче + при приёме), курьеры вернули полных, реализовано, самовывоз (бутыли, сумма, количество), пополнено (`franchiseeFill` + `fill` из CRM), франчайзи забрал пустых; остатки — полные, пустые, реализовано всего.

## Франчайзи ↔ аквамаркет (этап 5)
- `POST /franchiseeAquaMarketAction` (токен франчайзи, только свой аквамаркет):
  - `fill {bottles}` — полные франчайзи → аквамаркет (история `franchiseeFill`);
  - `take {full, empty}` — забрать полные и пустые разом: оба остатка проверяются и списываются одним `findOneAndUpdate` (`takeStockFilter`), при нехватке не списывается ничего, сообщение — `describeTakeShortage`; в историю пишутся `franchiseeFullPickup` и/или `franchiseeEmptyPickup`;
  - `takeEmpty {bottles}` — только для старых сборок приложения.
- Действия с `{bottles}` описаны в `franchiseeActionFlow` (`utils/aquaMarketStock.js`). Получателю бутыли добавляются после списания; при сбое списание откатывается.

## Пустые при закрытии заказа: недостача и возмещение
- Логика — `utils/orderEmptyBottles.js`. Курьер закрыл заказ, пустых меньше полных → недостача по владельцам доставленных бутылей (только из `bottleQueue`): доставлено − пустые, записанные этому владельцу (пустые раскладываются FIFO, как в `allocateCollectedEmpties`). Копится у франчайзи-владельца в `User.bottlesToCompensate` и пишется в `AquaMarketHistory` (`emptyShortfall`). Сбой только логируется.
- `realized` и `emptyShortfall` — учётные записи (`ACCOUNTING_HISTORY_ACTIONS`), из общих списков и графиков истории аквамаркета исключены.
- Возмещение: `POST /compensateFranchiseeBottles {franchisee, data, comment?}` (суперадмин) — операция цеха `compensation`: лимит +N, «к возмещению» −N; больше накопленного нельзя (guard в `bottleLedger`, `franchiseeGuardFor`). Удаление записи суперадмином откатывает обе стороны.
- Список на главной суперадмина «Пустых вернули меньше, чем полных» (`EmptyShortfallOrders`, ссылки на `/orderPage/:id`): `POST /getEmptyShortfallOrders {startDate, endDate}` (до 300 строк, индекс `Order.deliveredTime`). «Просмотрено» — `POST /markShortfallOrderReviewed {orderId}` ставит `Order.shortfallReviewedAt`, заказ пропадает из списка (остальное не меняется).

## Чьи бутыли где: курьеры и аквамаркеты (`utils/bottleOwnership.js`, `utils/bottleOwnershipStore.js`)
- Владелец бутыли — аквамаркет, из которого её впервые взял курьер (и его франчайзи); `aquaMarketId = null` — цех: полные, которых нет в очереди курьера, и пустые сверх доставленных полных.
- Курьер: `bottleQueue` — полные по владельцам (FIFO, по ней «реализовано»), `emptyQueue` — пустые по владельцам. При закрытии заказа пустые записываются владельцам доставленных бутылей, остаток — цеху (`allocateCollectedEmpties`). Реализация бутылей цеха аквамаркетам не засчитывается.
- Аквамаркет: `foreignStock` — чужие бутыли по владельцам `{aquaMarketId, franchiseeId, full, empty}`, свои = `full/empty` − чужие. Пишется только вместе с остатком одним `findOneAndUpdate` под `foreignStockVersion` (оптимистичная блокировка, до 3 попыток; сбой обновления курьера — `revertExchange`).
- Обмен с курьером (`planCourierExchange`; приложение аквамаркета `releaseBottles`/`acceptBottles` и CRM `/aquaMarketAction`): выдача полных — сначала чужие, затем свои (в очередь курьера в том же порядке); приём полных — из очереди курьера, сначала партии этого аквамаркета; приём пустых — из `emptyQueue` FIFO. Чужие остаются в аквамаркете как бутыли владельцев, не найденные в очереди — как бутыли цеха. Курьер при сдаче пустых в `releaseBottles` теперь тоже списывает `emptyBottles12/19`.
- Без курьера (самовывоз), франчайзи забирает/пополняет, правки остатка в CRM — разбивка не меняется. Если остаток стал меньше чужих, первыми считаются израсходованными свои, затем самые поздние чужие (`normalizeForeignStock`, при каждом чтении и записи).
- Просмотр: `POST /getFranchiseeBottleLocations {franchisee}` (суперадмин, карточка франчайзи — `FranchiseeBottleLocations`), `GET /getFranchiseeBottleLocationsMobile` (токен франчайзи, экран «Аналитика» — `BottleLocationsCard`): у курьеров всего и по курьерам, в чужих аквамаркетах.
- Правка суперадмином (только разбивка, остатки не меняются): `/getBottleOwnersAdmin`; `/getCourierBottleQueuesAdmin`, `/setCourierBottleQueuesAdmin {courierId, bottleQueue, emptyQueue}` (страница курьера — `CourierBottleQueues`); `/getAquaMarketForeignStockAdmin`, `/setAquaMarketForeignStockAdmin {aquaMarketId, foreignStock, foreignStockVersion}` (список аквамаркетов → «Чьи бутыли» — `AquaMarketForeignStock`; чужих не больше остатка, свой аквамаркет нельзя, устаревшая версия — 409). Франчайзи владельца сервер берёт из аквамаркета.
- Учёт с момента выкатки: что уже лежит у курьеров и в аквамаркетах, считается своим (или цеха у курьера) — при необходимости поправить вручную.
- Индексы: `AquaMarket { "foreignStock.franchiseeId": 1 }`, `CourierAggregator { "bottleQueue.franchiseeId": 1 }`, `{ "emptyQueue.franchiseeId": 1 }`.
- Тесты: `npm run test:partner` (`bottleOwnership.test.js`, `orderEmptyBottles.test.js`).

## Активность клиентов (`ClientActivityController`, суперадмин)
- «Клиенты, переставшие заказывать воду» — кнопка на главной суперадмина (`client/src/Components/LapsedClientsExportButton.js`) → `GET /getLapsedClientsAdmin` → Excel в браузере: userName, fullName, телефон, период заказов (дней), последние заказы, дата последнего заказа, дней без заказа. Расчёт — тот же ритм, что у партнёров (`clientRhythm`, `isLapsed`: прошло больше обычного интервала по трём последним доставкам, нет заказа в работе), по всем активным клиентам (`utils/lapsedClientsReport.js`, `loadAllClientsRhythm`). Клиенты меньше чем с тремя доставками не попадают.
- Регистрации и авторизации: журнал `ClientAuthEvent {client, type: register|login, method: otp|password, phone, mail}` пишется в `clientRegister`, `clientLogin`, `clientLoginOtp` (`utils/clientAuthEvents.js#recordClientAuthEvent`, никогда не бросает). `phone` — номер, по которому был вход (может быть дополнительным). События — только с момента выкатки.
- Страница `/superAdminClientAuthStats` → `POST /getClientAuthEventsAdmin {startDate, endDate, type?: all|register|login, page?}`: итоги за период, список по 100 с кнопкой «Перейти» на `/ClientPage/:id`. Период — дни Алматы, до 366 дней.
- Тесты: `npm run test:partner` (`utils/__tests__/clientActivityReports.test.js`).

## Доступ клиентского приложения

- Клиент — только из токена: `utils/clientAppAuth.js`. `clientApp` заменяет `clientId` в теле на клиента из токена, `ownOrder` проверяет, что `orderId` принадлежит ему. Новый запрос приложения — через них или `checkAuth` + `checkRole(["client"])`.
- `clientApp` принимает и просроченный токен (до 180 дней, подпись проверяется): версии приложения до 30.11.2026 не умеют обновлять сессию. Для оплаты сохранённой картой — строгий `checkAuth`. `/saveFcmToken`, `/removeFcmToken` пока пускают и без токена (`clientAppIfToken`): старые версии его не шлют.
- Клиент меняет в профиле только поля из `utils/clientSelfUpdate.js`, курьер о себе — из `utils/courierSelfUpdate.js`. Новое поле в приложении — добавить туда.
- Вход клиента только по коду (`utils/phoneOtpStore.js`: 5 минут, 5 попыток на код, 10 ошибок в час на номер). Запросы по паролю отвечают 410.
- Отмена клиентом — `utils/cancelClientOrder.js`, возврат ровно один раз. `res.json(документ)` не отдаёт хэши паролей и сессий (`utils/hideSecrets.js`), но на `.lean()` это не действует.
- Тесты: `npm run test:partner` (`clientAppAuth.test.js`, `crmAccess.test.js`).

## Оплата картой через ForteBank e-Commerce (тест, PayPlus остаётся основным)

- Кнопка «Оплата через Forte» в клиентском приложении (`TopUpMethod: 'forte'` — шторка способов `TopUpSheets.tsx` и «Проверить заказ» `CheckoutSheet.tsx`) открывает тот же `PaymentWebView` с `provider="forte"`. «Банковская карта» по-прежнему PayPlus.
- `POST /api/payment/forte/widget-config {amount}` (`checkAuth` + `checkRole(["client"])`, клиент из токена; 100–500 000 ₸) → CreateOrder в банке, `PaymentSession {orderId: "FB…", provider: "forte", forteOrderId, fortePassword (select: false)}` → `{ success, paymentUrl, orderId }`.
- Вебхука у Forte нет. Статус спрашиваем через getOrder (`utils/forteSync.js#syncForteSession`) из трёх мест: `GET /api/payment/forte/return?orderId=` (сюда банк возвращает клиента: success/error-редирект или страница «Проверяем оплату» с обновлением каждые 3 с до ~2 мин), `GET /api/payment/session-status` (опрос приложения, банк — не чаще раза в 3 с) и cron `utils/forteSessionsWatcher.js` (каждые 2 мин, pending старше 1 мин; через 24 ч — `fail`).
- Зачисление: атомарно `pending → success`, затем `$inc` баланса суммой сессии, `ClientPayment` (`sessionOrderId: FB…`, в истории — «карта»), push `balanceTopUpSuccess`. Сумма/валюта банка не совпала с сессией — не зачисляется и остаётся pending (ошибка в лог, разбор вручную).
- Заказ после оплаты: приложение передаёт в `widget-config` `pendingOrderDraft` (как у Kaspi, `utils/pendingOrderDraft.js`, `clientId` из черновика отбрасывается) → `PaymentSession.pendingOrderDraft`. После зачисления `forteSync` сам создаёт заказ (`claimPendingOrder` — ровно одна попытка), до ответа «успех». Приложение, отправив тот же заказ, получает «Заказ на эту дату уже существует» (`findDuplicateClientOrder` учитывает и сессии Forte) и считает это успехом. Окно оплаты закрыли, пока банк подтверждает (был переход на `/forte/return`), — приложение показывает «Платёж проверяется…», деньги и заказ придут сами.
- Клиент API — `utils/forteClient.js`. Env: `FORTE_API_URL`, `FORTE_HPP_URL`, `FORTE_LOGIN` (`TerminalSys/<login>`), `FORTE_PASSWORD`, `FORTE_REDIRECT_URL`. Без логина/пароля кнопка отвечает 503, cron выключен. Документация банка и вопросы к нему — `../Forte_Payment_Integration.md`.
- Диагностика Google Pay (тестирует не программист, телефона нет): на Android приложение внедряет в страницу Forte скрипт (`tibetskaya_client/src/components/payment/paymentDiagnostics.ts`) — есть ли `window.PaymentRequest` (без него Google Pay в WebView не работает: `pay.js` не открывает окно `pay.google.com` в WebView), user-agent (версия WebView — `Chrome/NN`), хосты iframe, ошибки JS страницы, результат `PaymentRequest.show/canMakePayment`. Нет `PaymentRequest` — подсказка «обновите Android System WebView». События → `POST /api/payment/forte/diagnostics {orderId?, provider, events[]}` (`checkAuth` + клиент, до 60 отчётов за 10 мин, до 20 событий; приложение — до 30 за открытие) → строка `[PaymentDiag]` в лог (`pm2 logs | grep PaymentDiag`) и `PaymentDiagnostic` (30 дней, TTL): `db.paymentdiagnostics.find().sort({createdAt: -1}).limit(50)`. Разбор — `utils/paymentDiagnostics.js` (только известные типы и поля).
- Тесты: `npm run test:partner` (`utils/__tests__/forte.test.js`, `paymentDiagnostics.test.js`).

## Vodoley: заказы и база клиентов (`VodoleyController`, суперадмин)

- Заказы: главная суперадмина → «Vodoley: Заказы» (`/superAdminVodoleyOrders`). Кнопка «Получить заказы» → `POST /syncVodoleyOrdersAdmin` → один `GET https://crm.vodoley.kz/api/partner/v1/orders?after=<nextAfter>` (`utils/vodoleyApi.js`). Ключ — только `Authorization: Bearer`, env `VODOLEY_API_KEY` (+ `VODOLEY_API_URL`); Vodoley пускает только с нашего сервера 185.146.3.110, с локальной машины будет 403.
- `utils/vodoleyOrdersSync.js`: сначала заказы (upsert по `orderNo`, только если пришёл больший `seq`; повтор старой версии — E11000, пропускается), потом `next_after` в `VodoleySyncState {key: "orders"}`. Не чаще раза в 10 с (`nextAllowedAt`, после 429 — Retry-After), `lockedUntil` против двойного нажатия. 100 заказов в ответе → страница сама повторит через 10 с. Ошибки Vodoley отдаём фронту не 403 (наш `api.js` на 403 разлогинивает).
- Заказы хранятся в `VodoleyOrder` (+ исходник в `raw`) и в наши `Order` не превращаются. Пробные (`test: true`, seq 1–6) скрыты фильтром, кнопка «Удалить пробные заказы» → `/deleteVodoleyTestOrdersAdmin`. Список: `/getVodoleyOrdersAdmin {deliveryDate?, includeTest?, status?, page?}`.
- Клиенты: «Vodoley: Клиенты» (`/superAdminVodoleyClients`) — загрузка xlsx «База клиентов Алматы, формат Каната, с ID» (`/importVodoleyClientsAdmin`, multipart `file`, до 10 МБ) → `VodoleyClient` (upsert по `vodoleyId` = столбец «ID клиента Vodoley», он же `client.id` в заказах). Примечание разбирается в `utils/vodoleyClientsImport.js`: по адресам — ориентир, получатель (имя/телефон), домофон, калитка/ворота, нужен пропуск (часы); по клиенту — «Оплачено талонами: N бут.» → `couponBottlesPaid`, «телефон/адрес/тару уточнить» → `toClarify`, «у Vodoley вода была бесплатной» → `freeWaterAtVodoley`; нераспознанное — `otherNotes`. Поиск и «Выгрузить в Excel» (листы «Клиенты» и «Адреса») — `/getVodoleyClientsAdmin {search?, page?, export?}`.
- Талоны: «Vodoley: Талоны» (`/superAdminVodoleyPrepaidClients`) — наши клиенты `sourceCompany: "vodoley"` с `paidBootlesFor19 > 0` или `paidBootlesFor12 > 0` (текущий остаток, а не `VodoleyClient.couponBottlesPaid` из файла), итоги и «Скачать Excel» в браузере. `POST /getVodoleyPrepaidClientsAdmin` (`requireSuperAdmin`) → `{rows, summary, truncated}`, до 10 000 строк, имена франчайзи одним запросом; логика — `utils/vodoleyPrepaidClients.js`.
- Тесты: `npm run test:partner` (`utils/__tests__/vodoley.test.js`, `vodoleyPrepaidClients.test.js`).

## Источник клиента (`Client.sourceCompany`, `Client.sourceExternalId`)

- `sourceCompany` — откуда клиент: `"tibetskaya"` (`OWN_CLIENT_SOURCE` из `Models/Client.js`, по умолчанию — приложение и CRM) или код компании, чью базу загрузили (`"vodoley"` и т.п.; латиница/цифры/`_`/`-`, приводится к нижнему регистру, `CLIENT_SOURCE_PATTERN`).
- `sourceExternalId` — ID клиента в системе этой компании (у Vodoley `CRM-N` / `AQUA-N`), у наших — `null`. Уникален в паре с `sourceCompany` (частичный уникальный индекс), поэтому импорт должен делать upsert по `{sourceCompany, sourceExternalId}`.
- Старым клиентам поле проставляет `migrations/set_client_source_company.js` (`--dry-run`); до миграции фильтр `{sourceCompany: "tibetskaya"}` их не найдёт (значение по умолчанию Mongoose подставляет только при чтении).
- CRM: карточка клиента — строка «Источник» (и «ID в их системе»); список клиентов — кнопки «Источник: Все / Тибетская / …» (видны, когда компаний больше одной), у чужих клиентов метка `[Vodoley]`, в Excel — столбцы «Источник» и «ID в системе источника». Подписи — `client/src/utils/clientSource.js` (новую компанию добавить в `CLIENT_SOURCE_LABELS`, иначе покажется код).
- Заказы: `Order.sourceCompany` — снимок источника клиента при создании (все три места: `addOrder`, `addOrder2` — источник из базы через `loadOrderSource`, клиент из тела не доверяется; приложение — `orderSourceOf(client)`). Старым заказам Vodoley поле проставляет `migrations/set_order_source_company.js` (`--dry-run`; только заказы с `date.d` за декабрь 2026); остальные старые заказы без поля = наши. CRM: строка «Источник» на странице заказа, метка `[Vodoley]` в списках заказов (`foreignSourceTag`); фильтр «Источник» (`Components/SourceFilter.js`) в списке заказов и завершённых заказах — `/getOrders`, `/getCompletedOrders`, `/getOrdersForExcel` принимают `source` (как `/getClients`).
- API: `GET /getClientSources` → `{sources}` (франчайзи — по своим клиентам); `/getClients` и `/getClientsForExcel` принимают `source` (`all` | код; разбор — `utils/clientSource.js#clientSourceCondition`, неверный — 400). `/updateClientData` поля источника не меняет (400).
- Перенос в наших клиентов (`utils/vodoleyClientsToCrm.js`, тот же `/importVodoleyClientsAdmin` + поля формы `franchiseeId` (обязательно, активный франчайзи) и `partnerId` (реферальный партнёр, по желанию)): примечание на баланс не влияет; «Остаток предоплаты, ₸» / «Цена 19 л» → `paidBootlesFor19` (физ. и юр. лица), остаток от деления (или вся сумма без цены) → `balance`; есть бутыли или форма «Талоны» → `paymentMethod/opForm: coupon`, «Наличные/QR» → `fakt`, «Постоплата» → `postpay`. Партнёр привязывается без бонусов (`partnerSignupBonusPaid: true`); бонусы за доставленные бутыли — по ставкам партнёра (0 — не начислять). Совпадение телефона с нашим клиентом не мешает (создаётся отдельный). Уже перенесённые (`sourceCompany: "vodoley"` + `sourceExternalId`) пропускаются — предоплата второй раз не зачисляется. Зачисление пишется в `ClientOperationLog`. Детали адресов (ориентир, получатель, домофон…) — в `Client.notes`. Клиенты сразу `verify.status: verified`.

## Смена адреса заказа (`OrderController.updateOrderAddress`, `utils/orderAddress.js`)

- Страница заказа → «Изменить адрес» (`client/src/Components/OrderAddressEdit.js`) → `POST /updateOrderAddress {orderId, address: {name, street, house, apartment, link, point}}` (`checkAuth`; суперадмин или франчайзи заказа, чужой заказ — 404, не 403). Меняется только заказ, карточка клиента и телефон — нет. Новая ссылка — только 2ГИС (прежняя ссылка заказа принимается как есть), координаты — обе или ни одной.
- `address.street/house/apartment` есть только у заказов с изменённым адресом; у остальных форма берёт части из такого же адреса клиента, иначе вся строка — в «улицу» (`client/src/utils/orderAddress.js`). При смене улицы/дома форма сбрасывает координаты и ставит поисковую ссылку 2ГИС, если их не вводили вручную.
- Доставленный/отменённый заказ не меняется (409, проверка атомарная в `findOneAndUpdate`). Если заказ у курьера-агрегатора — меняются и копии у него: `CourierAggregator.order` и `orders[]` (`clientAddress`, `clientAddressLink`, `clientPoints`) — приложение курьера увидит новый адрес при следующей загрузке данных.
- Тесты: `npm run test:partner` (`utils/__tests__/orderAddress.test.js`).

## Завершение заказа только у адреса (`utils/courierAtOrder.js`)

- `completeOrderCourierAggregator` сравнивает `location {lat, lon, accuracy}` из приложения курьера с `Order.address.point`: дальше `ORDER_COMPLETION_RADIUS_M` (150 м) — отказ `{success: false, code, message, distance}` со статусом 200 (при 4xx старые версии не показывают `message`). Коды: `TOO_FAR_FROM_ORDER`, `LOCATION_REQUIRED` (`location: null`), `LOCATION_INACCURATE` (погрешность больше радиуса), `APP_UPDATE_REQUIRED`.
- Не проверяется: заказ без координат, повторный запрос по уже доставленному заказу, смена статуса оператором в CRM. Старые версии приложения (поля `location` нет) пропускаются, пока в env не задано `COURIER_LOCATION_REQUIRED=true` — включить, когда все курьеры обновятся.
- Неверные координаты заказа исправляются на странице заказа — действует сразу, проверка читает заказ из базы.

## Доступ к запросам (`utils/crmAccess.js`)

- Запрос CRM обязан иметь проверку в `index.js`: `crmUser` (суперадмин, франчайзи), `crmStaff` (+ курьеры и цех, которые входят в CRM), `crmOrOwnCourier` / `crmOrAnyCourier` (+ приложение курьера), `crmOrOwnAquaMarket` / `crmOrAnyAquaMarket` (+ кабинет аквамаркета) или `checkAuth, requireSuperAdmin`. Один `checkAuth` пропускает и клиента с токеном приложения.
- Приложению курьера отказ отдаётся со статусом 200 и `success: false` — иначе с истёкшим токеном нельзя выйти из аккаунта.
- Открытые запросы перечислены в `utils/__tests__/crmAccess.test.js` (`OPEN_ROUTES`); новый запрос без проверки роняет тест. Запросы клиентского приложения с `clientId` в теле пока открыты.
- `/static` отдаёт только `addressImages` и `accessoriesImages`, а не всю папку проекта.

## Версия приложения курьера

- `CourierAggregator.appVersion` пишет само приложение с главного экрана (`courier/app/main.tsx`, `/updateCourierAggregatorData`, поле `appVersion`), если в CRM другая. Пусто — установлена версия, которая её ещё не присылает. Видно в списке курьеров-агрегаторов и на странице курьера.

## Оценки курьера в CRM (`CourierReviewController`, `utils/courierReviews.js`)

- Страница курьера → «Оценки клиентов» (`client/src/Components/CourierReviews.js`, только суперадмин) → `POST /getCourierReviewsAdmin {courierId, page?}` → `{reviews, hasMore}`, по 30, новые сверху. У курьера оценки не дублируются: берутся из `Order` (`clientReview`, `clientReviewComment`, `client`) по индексу `{ courierAggregator: 1, "date.d": -1 }`, миграция не нужна. Курьеру эти данные не отдавать (см. `getCourierAggregatorRating`).
- До декабря 2026 `clientAddPassword` (пароль клиента в CRM) ставил всем заказам клиента 5 и «Быстрая доставка»; это убрано, оставшиеся в базе такие оценки помечаются `isAuto`.
- Тесты: `npm run test:partner` (`Controllers/__tests__/courierReviewController.test.js`).

## Kaspi (ApiPay): пополнение баланса из приложения (`ApiPayController`)

- `POST /api/apipay/qr/create {amount, pendingOrderDraft?}`, `GET /api/apipay/qr/:id?sync=1`, `POST /api/apipay/qr/:id/cancel` — `checkAuth` + `checkRole(["client"])`, клиент только из токена (чужой `clientId` в теле — 403, чужой счёт — 404, номера счетов идут подряд). Ответ — только поля для приложения (`toClientInvoice`), без webhook-событий и черновика. `POST /api/apipay/qr/check` — `requireSuperAdmin`.
- Оплата обрабатывается и webhook-ом, и `sync=1`: при `paid` sync вызывает ту же `handleInvoiceStatusChanged` (атомарный claim `paymentApplied`) — зачисление и заказ из `pendingOrderDraft` готовы до ответа. Раньше sync только ставил `paid`, и приложение отправляло заказ раньше зачисления («Недостаточно средств»).
- Зачисление и списание заказа — `$inc` (`topUpClientBalance`, `createClientOrderCore` → `buildOrderWalletInc` из `utils/clientWallet.js`), без чтения + `save()`: одновременные пополнение и заказ не затирают друг друга.
- В приложении действие «оформить заказ после оплаты» привязано к счёту Kaspi (`pendingKaspiActionRef`) и сбрасывается при отмене пополнения.
- Тесты: `npm run test:partner` (`pendingOrderDraft.test.js`, `clientOrderDuplicate.test.js`, `clientWallet.test.js`, `forte.test.js`).

## Покупка недостающих талонов в приложении (`utils/couponPurchase.js`)

- Клиенту на талонах (`paymentMethod: "coupon"`, без счетов юрлица) не хватает талонов на заказ → приложение предлагает «Докупить талоны» (не пополнение денег: деньги талонов не дают). Только недостающие на этот заказ, по обычной цене клиента `price19/price12`.
- Приложение шлёт `purchaseCoupons: true` + `pendingOrderDraft` (`opForm: "coupon"`) в `POST /api/apipay/qr/create` или `/api/payment/forte/widget-config`. Сумму и количество считает **только сервер** (`resolveCouponPurchase` → `planCouponPurchase`: недостача = заказ − текущий остаток, отрицательный остаток не уменьшает покупку; к сумме добавляются недостающие на балансе деньги за новую тару — её талоны не покрывают). `amount` из запроса не используется. Талонов хватает / нет цены / не на талонах — 400 с текстом.
- Снимок `couponPurchase {b19, b12, price19, price12, couponAmount}` — в `ApiPayInvoice` / `PaymentSession`. При зачислении `buildPaymentCreditInc`: `$inc` `paidBootlesFor19/12`, остаток суммы — на `balance` (оплачено меньше стоимости талонов — всё на баланс), запись в `ClientOperationLog` (`changedBy: "Kaspi (приложение)" | "Forte (приложение)"`). Затем заказ из черновика, как обычно.
- Цены новой тары — `NEW_TARE_PRICE` там же (`computeOrderTare` использует и `createClientOrderCore`); в приложении та же константа в `components/home/orderForm.ts`, расчёт для показа — `utils/clientWallet.ts#planCouponPurchase`.
- Тесты: `npm run test:partner` (`couponPurchase.test.js`, `forte.test.js`).

## Постоплата: кошелёк в минус (`utils/clientWallet.js`)

- Клиент с формой оплаты «Постоплата» (`Client.opForm: "postpay"`, ставится в карточке клиента) заказывает из приложения с баланса/бутылей без проверки нехватки: `createClientOrderCore` пропускает «Недостаточно средств / бутылей», списание уводит `balance` и `paidBootlesFor19/12` в минус (`clientAllowsNegativeWallet`).
- Приложению отдаётся `allowNegativeWallet` (`buildClientData` при входе, `/getClientDataMobile` при обновлении профиля, ответ `/updateClientDataMobile`): «Проверить заказ» не показывает нехватку; каждый флоу оформления (`HomeScreen`, `HistoryScreen`, `AddOrderScreen`) сам проверяет `clientAllowsNegativeWallet` и отправляет заказ без пополнения. `openTopUpModal` постоплату не обходит — всегда открывает пополнение.
- Тесты: `npm run test:partner` (`utils/__tests__/clientWallet.test.js`).
