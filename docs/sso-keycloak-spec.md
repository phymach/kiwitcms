# Kiwi TCMS：Keycloak SSO 登入 — 需求規格

> 狀態：草稿（含「待使用者確認」項目，見第 8 節）
> 對應設計：`docs/sso-keycloak-design.md`
> 原始需求：「kiwiTCMS需要增加sso, keycloak登入的功能, 不要用註冊帳號的方式」
> 修訂紀錄：r2 — SSO 登入入口改為 POST + CSRF（FR-3、AC-4 修改；新增 AC-4a）
> 修訂紀錄：r3 — 本機範例對應表改為只對應 `kiwi-admins → Administrator`，`Tester`（`DEFAULT_GROUPS`）保持非受管，所有 SSO 使用者都保有 `DEFAULT_GROUPS`（Q5 範例修改；FR-13 規則不變）

## 1. 背景與目標

### 1.1 現況
- 登入只有本地帳密：`/accounts/login/`（`tcms.kiwi_auth.views.LoginViewWithCustomTemplate`，Django `ModelBackend`）。
- 帳號來源為自助註冊 `/accounts/register/`（受 `KIWI_REGISTRATION_ENABLED` 控制，預設開啟）+ Email 確認，或由管理員在 Admin 建立。
- 新使用者由 `tcms.utils.permissions.initiate_user_with_default_setups()` 加入 `DEFAULT_GROUPS`（預設 `Tester`）並設 `is_staff=True`。
- 專案內沒有任何 SSO / OIDC / social-auth 套件。
- RPC API（`Auth.login`）以帳密呼叫 `django.contrib.auth.authenticate()`。

### 1.2 目標
1. 使用者可透過 Keycloak（OpenID Connect）登入 Kiwi TCMS。
2. 不再透過「自助註冊」建立帳號；帳號來源改為 Keycloak 身分。
3. 本機開發環境可一鍵啟動含 Keycloak 的環境供開發與測試。

## 2. 名詞
| 名詞 | 定義 |
|---|---|
| IdP | Identity Provider，此處指 Keycloak realm |
| SSO 使用者 | 至少成功以 Keycloak 登入過一次、已與 Keycloak `sub` 綁定的 Kiwi 帳號 |
| 本地登入 | 現有的帳號/密碼表單登入 |
| JIT 建立 | Just-In-Time：首次 SSO 登入時自動建立 Kiwi 帳號 |
| 受管群組 | 出現在「Keycloak 群組 → Kiwi 群組」對應表中的 Kiwi 群組 |

## 3. 使用者故事
- US-1：身為公司員工，我想在登入頁按「使用 Keycloak 登入」，用公司帳號登入，不必另外註冊 Kiwi 帳號。
- US-2：身為系統管理員，我想透過設定（環境變數）啟用/停用 SSO，不必修改程式碼。
- US-3：身為系統管理員，我想讓 Keycloak 的群組自動決定使用者在 Kiwi 的群組（權限）。
- US-4：身為系統管理員，我想關閉自助註冊，避免出現非公司身分的帳號。
- US-5：身為使用者，我登出 Kiwi 時也一併登出 Keycloak 的 session（依設定）。
- US-6：身為開發者，我想用 docker compose 在本機起 Kiwi + Keycloak 並有測試帳號可直接登入。
- US-7：身為已有本地帳號的使用者，我第一次用 SSO 登入時應登入到原本的帳號，而不是產生新帳號（依設定）。

## 4. 功能需求

### SSO 啟用與設定
- **FR-1 SSO 開關**：SSO 功能由設定 `KIWI_SSO_ENABLED`（預設 `False`）控制。關閉時系統行為與現況完全相同（登入頁無 SSO 按鈕、SSO 相關 URL 回 404）。
- **FR-2 連線設定**：Keycloak 連線資訊全部由環境變數提供（亦可由 `local_settings.py` / `tcms_settings_dir` 覆寫）：realm 的 OIDC issuer URL、client ID、client secret、是否驗證 TLS 憑證。端點（authorization / token / userinfo / jwks / end_session）由 OIDC discovery 自動取得，不需逐一設定。

### 登入流程
- **FR-3 SSO 登入入口**：SSO 啟用時，登入頁 `/accounts/login/` 顯示「使用 {顯示名稱} 登入」按鈕（顯示名稱可設定，預設 `Keycloak`）。按鈕以帶 CSRF token 的 POST 送出至 SSO 登入入口；入口只接受 POST（GET 不得發起登入），驗證通過後導向 Keycloak 登入頁（Authorization Code Flow）。
- **FR-4 登入完成**：Keycloak 驗證成功導回 Kiwi 後，使用者成為已登入狀態，並導向原本要去的頁面（`next` 參數，僅允許站內路徑），無 `next` 時導向首頁 Dashboard。
- **FR-5 本地登入保留與否**：由設定 `KIWI_SSO_LOCAL_LOGIN_ENABLED` 控制（預設值待確認，見 Q2）。
  - `True`：登入頁同時顯示帳密表單與 SSO 按鈕；「忘記密碼」可用。
  - `False`：登入頁只顯示 SSO 按鈕；對 `/accounts/login/` 的帳密 POST 回應 HTTP 403；「忘記密碼」連結隱藏且 `/accounts/passwordreset/*` 回 404；`/admin/login/` 一律導向 `/accounts/login/`。
- **FR-6 Admin 登入頁統一**：SSO 啟用時，`/admin/login/` 一律 302 導向 `/accounts/login/`（保留 `next`），避免繞過 FR-5。

### 帳號建立與對應（取代註冊）
- **FR-7 停用自助註冊**：SSO 啟用時，不論 `KIWI_REGISTRATION_ENABLED` 為何，`/accounts/register/` 回 404，登入頁與導覽列的「Register」連結不顯示。
- **FR-8 身分綁定**：Kiwi 帳號與 Keycloak 使用者以 Keycloak `sub`（不可變 ID）綁定。已綁定者後續登入一律以 `sub` 找回同一帳號，即使 Keycloak 端 username / email 變更。
- **FR-9 既有帳號以 Email 對應**：未綁定的 Keycloak 身分首次登入時，若 `KIWI_SSO_ASSOCIATE_BY_EMAIL=True`（預設待確認，見 Q4），且 Keycloak 回傳 `email_verified=true`，且 Kiwi 中「恰好一個」帳號 email（不分大小寫）相同，則綁定到該帳號。若有多個相同 email 帳號，登入失敗並顯示錯誤（FR-17）。
- **FR-10 首次登入建立帳號（JIT）**：未綁定且 FR-9 找不到帳號時：
  - `KIWI_SSO_AUTO_CREATE_USERS=True`：自動建立 Kiwi 帳號（username 取 `preferred_username`；若與既有帳號衝突則自動加後綴使其唯一），密碼設為不可用（unusable），套用 `DEFAULT_GROUPS` 與 `is_staff=True`（同現有註冊行為），並送出 `USER_REGISTERED_SIGNAL`。
    - 若 `AUTO_APPROVE_NEW_USERS=False`：帳號建立為停用（`is_active=False`），本次登入失敗並提示「帳號待管理員啟用」。
  - `KIWI_SSO_AUTO_CREATE_USERS=False`：不建立帳號，登入失敗並提示「尚無 Kiwi 帳號，請聯絡管理員」。管理員須先在 Admin 建立帳號（username 或 email 須能被 FR-9 對應）。
  - 預設值待確認（見 Q3）。
- **FR-11 個人資料同步**：每次 SSO 登入以 Keycloak claims 更新該帳號的 `first_name`（`given_name`）、`last_name`（`family_name`）、`email`（`email`）；claim 為空時不覆寫。username 建立後不再變更。
- **FR-12 停用帳號**：Kiwi 中 `is_active=False` 的帳號以 SSO 登入時拒絕登入並提示「帳號已停用，請聯絡管理員」。

### 群組 / 權限對應
- **FR-13 群組對應**：可設定「Keycloak 群組名稱 → Kiwi 群組名稱清單」對應表（`KIWI_SSO_GROUP_MAPPING`，JSON，預設空）。Keycloak 群組由 ID token / userinfo 的 claim 取得（claim 名稱可設定，預設 `groups`；群組值若為完整路徑 `/a/b` 則取去掉開頭 `/` 的值比對）。
  - 每次 SSO 登入：對每個「受管群組」，使用者的 Keycloak 群組有對應到它就加入，否則移出。
  - 非受管群組（例如管理員手動加入的群組、`DEFAULT_GROUPS`，除非其也出現在對應表中）不被變動。
  - 對應表引用不存在的 Kiwi 群組時略過該項並記錄 warning log，不影響登入。
- **FR-14 超級使用者對應**：可設定 `KIWI_SSO_SUPERUSER_GROUPS`（逗號分隔的 Keycloak 群組，預設空）。非空時，每次 SSO 登入依使用者是否屬於其中任一群組設定 `is_superuser`。設定為空時不變動 `is_superuser`。

### 登出
- **FR-15 登出**：SSO 啟用且 `KIWI_SSO_LOGOUT_FROM_IDP=True`（預設待確認，見 Q6）時，透過 SSO 登入的使用者按「Logout」後，先清除 Kiwi session，再導向 Keycloak end-session endpoint（RP-Initiated Logout），完成後回到 `/accounts/login/`。以本地帳密登入的 session，或該設定為 `False` 時，行為同現況（只清除 Kiwi session，回登入頁）。

### UI
- **FR-16 密碼相關 UI**：密碼不可用（SSO 建立）的帳號，導覽列不顯示「Change password」。

### 錯誤處理
- **FR-17 錯誤顯示**：下列情況不得出現 HTTP 500，須導回 `/accounts/login/` 並以頁面訊息（Django messages）顯示可理解的錯誤：
  - 使用者在 Keycloak 取消登入或 Keycloak 回傳 error。
  - state 不符 / 過期（例如重複使用回呼 URL）。
  - Keycloak 無法連線或逾時（discovery、token、userinfo）。
  - ID token 驗證失敗（簽章、issuer、audience、nonce、過期）。
  - FR-9 email 對應到多個帳號、FR-10 不允許建立帳號、帳號待啟用、FR-12 帳號停用。
- **FR-18 錯誤記錄**：FR-17 的每種錯誤以 `WARNING` 以上等級寫入 log，內容包含錯誤類型與 Keycloak `sub`（若已取得），不得包含 token、client secret 或密碼。

### RPC / API
- **FR-19 RPC 行為**：`Auth.login`（XML-RPC/JSON-RPC）維持以本地帳密驗證，不受 SSO 影響（行為待確認，見 Q7）。SSO 建立的帳號因無可用密碼，預設無法用 `Auth.login`；管理員可為其手動設定本地密碼。

### 開發環境
- **FR-20 本機 Keycloak**：`docker-compose.local.yml` 疊加 `docker-compose.yml` 後，可啟動 Keycloak（dev 模式），並自動匯入一個測試 realm，包含：
  - 已設定好 redirect URI 與 post-logout redirect URI 的 confidential client。
  - `groups` claim mapper。
  - 測試群組與至少 3 個測試使用者（一般測試者、管理員群組成員、無群組使用者），email 皆已驗證。
  - Kiwi web 容器已設定好對應的 `KIWI_SSO_*` 環境變數，啟動後可直接以測試使用者 SSO 登入。

## 5. 非功能需求
- **NFR-1 安全**：使用 OIDC Authorization Code Flow + confidential client；必須驗證 `state` 與 `nonce`、ID token 簽章（JWKS）、`iss`、`aud`、`exp`。client secret 只能經環境變數或設定檔提供，不得寫入 repo（本機開發用的 dev secret 除外，且僅存在於 dev 專用檔案）。
- **NFR-2 安全**：`next` 導向只允許站內路徑（防 open redirect）。
- **NFR-3 相容性**：與 `requirements/base.txt` 的 Django 6.1 相容；新套件須為固定版本（`==`），符合專案現有 pin 慣例。
- **NFR-4 相容性**：`KIWI_SSO_ENABLED=False`（預設）時，現有自動化測試全部通過、行為不變。新增 DB migration 只能來自新套件本身，不修改既有 model。
- **NFR-5 效能**：OIDC discovery 結果需快取（避免每次登入都打 discovery）；SSO 登入除與 Keycloak 的必要往返外，不新增額外外部呼叫。
- **NFR-6 可維運性**：所有設定可由環境變數完成；文件中提供 Keycloak client 設定步驟（給正式環境用）。
- **NFR-7 i18n**：新增的使用者可見字串使用 `gettext`/`{% trans %}` 包裝。

## 6. 驗收標準

以下 AC 中「SSO 啟用」指 `KIWI_SSO_ENABLED=True` 且 Keycloak 連線設定正確。

| AC | 對應 FR | 條件 / 步驟 | 預期結果 |
|---|---|---|---|
| AC-1 | FR-1 | SSO 停用，GET `/accounts/login/` | 頁面不含 SSO 按鈕；GET `/login/oidc/` 回 404 |
| AC-2 | FR-1, NFR-4 | SSO 停用，執行現有 `kiwi_auth` 測試 | 全部通過 |
| AC-3 | FR-3 | SSO 啟用，GET `/accounts/login/` | 頁面含連到 `/login/oidc/` 的按鈕，文字含設定的顯示名稱 |
| AC-4 | FR-3, NFR-1 | SSO 啟用，POST `/login/oidc/`，body 含有效 CSRF token 與 `next=/plan/search/` | 302 至 Keycloak authorization endpoint，query 含 `client_id`、`response_type=code`、`scope` 含 `openid`、`state`、`nonce`、`redirect_uri=https://<host>/complete/oidc/` |
| AC-4a | FR-3, NFR-1 | SSO 啟用，(1) GET `/login/oidc/?next=/plan/search/`；(2) POST `/login/oidc/` 但不帶 CSRF token（以 `Client(enforce_csrf_checks=True)` 測） | (1) HTTP 405；(2) HTTP 403；兩者皆不導向 Keycloak、session 中不產生 state |
| AC-5 | FR-4 | 模擬 Keycloak 成功回呼（有效 code、state、ID token） | 使用者已登入；302 至 `/plan/search/` |
| AC-6 | FR-4, NFR-2 | 以 `next=https://evil.example.com/` 發起 SSO 登入並成功回呼 | 導向站內首頁，不導向外站 |
| AC-7 | FR-5 | SSO 啟用、本地登入啟用，以正確帳密 POST `/accounts/login/` | 登入成功（同現況） |
| AC-8 | FR-5 | SSO 啟用、本地登入停用，GET `/accounts/login/` | 無帳密欄位、無「Forgot password」連結，有 SSO 按鈕 |
| AC-9 | FR-5 | SSO 啟用、本地登入停用，以正確帳密 POST `/accounts/login/` | HTTP 403，未登入 |
| AC-10 | FR-5 | SSO 啟用、本地登入停用，GET `/accounts/passwordreset/` | 404 |
| AC-11 | FR-6 | SSO 啟用，GET `/admin/login/?next=/admin/` | 302 至 `/accounts/login/?next=/admin/` |
| AC-12 | FR-7 | SSO 啟用且 `KIWI_REGISTRATION_ENABLED=True`，GET `/accounts/register/` | 404；登入頁與導覽列無「Register」連結 |
| AC-13 | FR-8 | 已綁定 `sub=S1` 的帳號 U1；Keycloak 回傳 `sub=S1` 但 email/username 已改變 | 登入為 U1，不建立新帳號 |
| AC-14 | FR-9 | 對應開啟；本地帳號 U2 email `Alice@Example.com`；Keycloak 回傳 `email=alice@example.com`, `email_verified=true`，未綁定 | 登入為 U2，且 U2 與該 `sub` 綁定 |
| AC-15 | FR-9 | 同 AC-14 但 `email_verified=false` | 不綁定 U2；依 FR-10 處理（建立新帳號或拒絕） |
| AC-16 | FR-9, FR-17 | 對應開啟；兩個帳號 email 相同；Keycloak 回傳該 email 且已驗證 | 未登入；導回登入頁並顯示 email 重複錯誤；不建立帳號 |
| AC-17 | FR-10 | JIT 開啟、`AUTO_APPROVE_NEW_USERS=True`，全新 Keycloak 使用者 `preferred_username=carol` | 建立 `carol`，`is_active=True`、`is_staff=True`、屬於 `Tester`、`has_usable_password()==False`；已登入；`USER_REGISTERED_SIGNAL` 被送出一次 |
| AC-18 | FR-10 | 同 AC-17 但已存在未綁定、email 不同的本地帳號 `carol` | 建立的新帳號 username 不等於 `carol` 且以 `carol` 開頭；原 `carol` 不變 |
| AC-19 | FR-10 | JIT 開啟、`AUTO_APPROVE_NEW_USERS=False`，全新使用者 | 帳號建立且 `is_active=False`；未登入；登入頁顯示「待管理員啟用」 |
| AC-20 | FR-10 | JIT 關閉，全新使用者且無 email 對應帳號 | 不建立帳號（User 數不變）；未登入；顯示「請聯絡管理員」 |
| AC-21 | FR-11 | 已綁定帳號；Keycloak 回傳新的 given_name/family_name/email | 三個欄位被更新；username 不變 |
| AC-22 | FR-11 | Keycloak 未回傳 `family_name` | `last_name` 保持原值 |
| AC-23 | FR-12 | 已綁定帳號 `is_active=False` | 未登入；顯示「帳號已停用」 |
| AC-24 | FR-13 | 對應表 `{"kiwi-admins": ["Administrator"]}`；使用者 Keycloak 群組含 `kiwi-admins` | 使用者加入 `Administrator` |
| AC-25 | FR-13 | 承 AC-24，使用者之後在 Keycloak 被移出 `kiwi-admins` 再登入 | 使用者被移出 `Administrator`；`Tester` 及其他非受管群組不變 |
| AC-26 | FR-13 | Keycloak 群組值為 `/kiwi-admins`（完整路徑） | 與 AC-24 結果相同 |
| AC-27 | FR-13 | 對應表引用不存在的 Kiwi 群組 `Ghost` | 登入成功；log 出現 warning；不建立 `Ghost` |
| AC-28 | FR-14 | `KIWI_SSO_SUPERUSER_GROUPS=kiwi-admins`；使用者屬該群組 / 不屬該群組 | `is_superuser` 分別為 True / False |
| AC-29 | FR-14 | `KIWI_SSO_SUPERUSER_GROUPS` 為空；既有超級使用者以 SSO 登入 | `is_superuser` 仍為 True |
| AC-30 | FR-15 | IdP 登出開啟；SSO 登入後 POST `/accounts/logout/` | Kiwi session 清除；302 至 Keycloak end_session endpoint，query 含 `id_token_hint`、`client_id`、`post_logout_redirect_uri=https://<host>/accounts/login/` |
| AC-31 | FR-15 | 以本地帳密登入後 POST `/accounts/logout/` | 302 至 `/accounts/login/`（不經 Keycloak） |
| AC-32 | FR-15 | IdP 登出關閉；SSO 登入後登出 | 302 至 `/accounts/login/` |
| AC-33 | FR-16 | SSO 建立的帳號登入後檢視任一頁 | 導覽列無「Change password」；本地帳號仍有 |
| AC-34 | FR-17 | 回呼帶 `error=access_denied` | 302 至 `/accounts/login/`，顯示錯誤訊息，非 500 |
| AC-35 | FR-17 | 回呼帶錯誤 `state` | 同上 |
| AC-36 | FR-17 | Keycloak 無法連線（discovery 或 token 端點連線失敗） | 同上，訊息為「無法連線至登入服務」 |
| AC-37 | FR-17 | ID token `aud` 不符 / 簽章錯誤 / 過期 | 同上 |
| AC-38 | FR-18 | 觸發 AC-34~37 | log 有 WARNING 記錄；log 內容不含 token 與 secret 字串 |
| AC-39 | FR-19 | SSO 啟用（任何本地登入設定），本地帳號以正確帳密呼叫 RPC `Auth.login` | 成功回傳 session id |
| AC-40 | FR-19 | SSO 建立的帳號呼叫 RPC `Auth.login`（任意密碼） | 失敗（Wrong username or password） |
| AC-41 | FR-20 | `docker compose -f docker-compose.yml -f docker-compose.local.yml up -d`，以瀏覽器開 `https://localhost/accounts/login/`，按 SSO 按鈕，用測試帳號登入 | 成功登入 Kiwi；登出後回到 Kiwi 登入頁，再按 SSO 按鈕需重新輸入 Keycloak 密碼 |
| AC-42 | NFR-1 | 檢查 repo | 除 dev 專用 realm 匯入檔與 `docker-compose.local.yml` 外，無 client secret |

## 7. 範圍外
- SAML、LDAP、Kerberos 或其他 IdP（設計採通用 OIDC，理論上可接其他 OIDC IdP，但不驗收）。
- 多個 IdP 同時啟用。
- Keycloak 端 back-channel logout / front-channel logout（Keycloak 主動通知 Kiwi 登出）。
- Kiwi session 與 Keycloak token 的效期同步 / refresh token 續期。
- RPC API 的 token / Bearer 認證（SSO 使用者使用 API 的方案）。
- 從 Keycloak 批次預先匯入使用者（SCIM / 同步排程）。
- 多租戶（kiwitcms-tenants）情境。
- 正式環境 Keycloak 的安裝與維運；正式環境 TLS 設定。
- 修改 Keycloak 登入頁外觀。
- 「Reset email address」功能的調整（SSO 使用者的 email 會在下次登入被 Keycloak 值覆寫）。
- 以 GET 連結直接發起 SSO 登入（例如書籤 `/login/oidc/`）；入口只接受 POST。

## 8. 待確認問題

| # | 問題 | 阻擋設計？ | 建議預設 |
|---|---|---|---|
| Q1 | 「不要用註冊帳號的方式」是指：(a) 關閉自助註冊、改由 SSO 首次登入自動建立帳號；(b) 關閉自助註冊、帳號只能由管理員預先建立，SSO 只負責驗證；(c) 其他？ | 否（設計以設定切換支援 a/b，但需確認預設與驗收重點） | (a)，即 Q3 預設 JIT 開啟 |
| Q2 | 啟用 SSO 後是否保留本地帳密登入？ | 否（`KIWI_SSO_LOCAL_LOGIN_ENABLED` 可切換） | 保留（`True`），作為 Keycloak 故障時管理員的備援；確定穩定後可關閉 |
| Q3 | 首次 SSO 登入是否自動建立帳號（JIT）？新帳號是否需管理員核准？ | 否（設定切換） | JIT 開啟、`AUTO_APPROVE_NEW_USERS=True`（不需核准） |
| Q4 | 既有本地帳號是否以「已驗證的 email」自動綁定到 Keycloak 身分？還是以 username 對應？ | 否（設定切換，但 username 對應不在設計內） | 以已驗證 email 綁定（開啟） |
| Q5 | Kiwi 群組/權限是否要依 Keycloak 群組（或 realm/client role）自動對應？若要，對應關係為何（例如 `kiwi-admins → Administrator`）？是否要讓某群組成為 superuser？注意：若把 `DEFAULT_GROUPS` 內的群組（如 `Tester`）放進對應表，它就成為受管群組，沒有對應 Keycloak 群組的使用者會在登入時被移出該群組。 | 否（對應表為設定值；但若要用「role」而非「group」需告知） | 使用 Keycloak **群組**；正式環境預設對應表為空，由部署時設定；所有 SSO 使用者一律保有 `DEFAULT_GROUPS`（`Tester`），對應表只用來**額外**授予群組（本機範例：`{"kiwi-admins": ["Administrator"]}`），不把 `Tester` 列入 |
| Q6 | 登出 Kiwi 時是否同時登出 Keycloak（影響同一 Keycloak 下其他系統的 SSO session）？ | 否（設定切換） | 同時登出（`True`） |
| Q7 | RPC API（tcms-api、自動化上傳測試結果）如何處理？SSO 使用者是否需要用 API？ | 否（預設維持現況） | 維持本地帳密；自動化用專用本地帳號；API token 方案另案處理 |
| Q8 | Keycloak 是既有的外部實例，還是要放進 docker-compose 一起部署？正式環境的 Keycloak URL、realm、client ID 是否已有？ | 否（本機開發一律在 compose 內起 Keycloak；正式環境只需環境變數） | 本機：compose 內 dev Keycloak；正式：連既有外部 Keycloak |
| Q9 | 正式環境 Kiwi 對外網址（決定 Keycloak client 的 redirect URI）？是否在反向代理後面、使用非 443 埠？ | 否（部署設定） | 由部署時提供，文件說明 redirect URI 格式 |
