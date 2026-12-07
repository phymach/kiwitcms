# Kiwi TCMS：Keycloak SSO 登入 — 設計文件

> 對應需求：`docs/sso-keycloak-spec.md`（FR / NFR / AC 編號沿用）
> 設計中標示【Qn】的預設值依需求第 8 節建議預設，若使用者回覆不同只需改設定預設值，不影響架構。
> 修訂紀錄：r2 — social-auth-app-django 8.2.0 的 begin view 為 `@require_POST` + CSRF；SSO 按鈕改為 POST 表單（§1 時序圖、§3、§5.5、§5.7、§7、§9、§10 更新）
> 修訂紀錄：r3 — 本機範例對應表改為 `{"kiwi-admins": ["Administrator"]}`，移除 `kiwi-testers → Tester`；`Tester`（`DEFAULT_GROUPS`）保持非受管，所有 SSO 使用者都保有 `DEFAULT_GROUPS`（§4 `SSO_GROUP_MAPPING` 說明、§8.1、§8.2 更新；FR-13 與 `sync_groups` 邏輯不變）
> 修訂紀錄：r4 — 移除文件中的 dev client secret、測試帳號密碼與 Keycloak bootstrap 管理員帳密字串，改為佔位符／指向 `tests/keycloak/kiwitcms-realm.json` 與 `docker-compose.local.yml`（§8.1、§8.2 更新）

## 1. 架構概覽

採用 **social-auth-app-django（python-social-auth）的通用 OpenID Connect backend**，透過 OIDC discovery 對接 Keycloak realm。帳號建立、綁定、群組同步全部以 social-auth 的 **pipeline** 步驟實作；登入頁、登出、註冊/密碼頁的開關在 `tcms.kiwi_auth` 既有 view 上以「請求時檢查設定」實作。

```mermaid
sequenceDiagram
    participant B as Browser
    participant K as Kiwi (Django)
    participant KC as Keycloak realm
    B->>K: GET /accounts/login/
    K-->>B: 登入頁（SSO 按鈕 = POST 表單 -> /login/oidc/，含 csrfmiddlewaretoken、next）
    B->>K: POST /login/oidc/ (csrfmiddlewaretoken, next=/x/)
    K->>KC: (首次/快取過期) GET /.well-known/openid-configuration
    K-->>B: 302 authorization_endpoint (state, nonce, redirect_uri)
    B->>KC: 登入
    KC-->>B: 302 /complete/oidc/?code&state
    B->>K: GET /complete/oidc/?code&state
    K->>KC: POST token_endpoint (code, client secret)
    K->>KC: GET jwks / userinfo
    K->>K: 驗證 id_token -> pipeline(綁定/建立/同步群組/存 id_token)
    K-->>B: 302 next (已登入)
    B->>K: POST /accounts/logout/
    K-->>B: 302 KC end_session_endpoint?id_token_hint&post_logout_redirect_uri
    KC-->>B: 302 /accounts/login/
```

元件：
- `social_django`（新增 app，提供 `UserSocialAuth` 表：user ↔ provider `sub` 綁定）
- `tcms.kiwi_auth.sso` 新套件：backend 子類、pipeline 步驟、例外、URL、view 包裝、輔助函式
- `tcms.kiwi_auth.views`：登入/登出/密碼重設/註冊/admin login 的 SSO 開關邏輯
- 樣板：`registration/login.html`、`navbar.html`
- 本機開發：`docker-compose.local.yml` 加 Keycloak 服務 + realm 匯入檔

## 2. 套件選擇與取捨

| 方案 | 優點 | 缺點 | 結論 |
|---|---|---|---|
| **social-auth-app-django 8.2.0**（social-core OIDC backend） | 官方分類支援 Django 6.0/6.1、Python 3.14；Kiwi TCMS Enterprise 上游也用此套件（文件中 `django_social_auth.py` 設定檔慣例）；pipeline 可精確控制「不建立帳號 / 依 email 綁定 / 群組同步」；內建 state、nonce、JWKS、iss/aud/exp 驗證；discovery 結果有快取；`UserSocialAuth` 以 `sub` 綁定 | 多一個 app 與 migration（`social_auth_*` 表）；begin view 只接受 POST + CSRF（見下） | **採用** |
| mozilla-django-oidc 5.0.2 | 輕量、無額外資料表 | PyPI 分類只到 Django 5.2，未宣告支援 6.1；無 `sub` 綁定表（以 email 找使用者，email 變更即斷線，違反 FR-8） | 不採用 |
| django-allauth | 功能完整 | 自帶整套帳號/註冊流程與樣板，與 Kiwi 既有 `kiwi_auth` 重疊大、侵入性高 | 不採用 |
| social-core `KeycloakOAuth2` backend | 名稱直觀 | 需手動貼 realm 公鑰與各端點 URL，不走 discovery，金鑰輪替時會壞 | 不採用，改用通用 `OpenIdConnectAuth` |

其他取捨：
- **SSO 登入入口只接受 POST + CSRF（r2）**：social-auth-app-django 8.2.0 的 `social_django.views.auth` 為 `@require_POST` 並受 CSRF 保護，可防止 login CSRF（第三方頁面以 GET/圖片連結強迫使用者啟動 SSO 流程）。決定**沿用套件行為，不提供 GET 繞過**；登入頁按鈕改為 POST 表單。代價：無法用書籤/純連結直接發起 SSO（已列範圍外）。
- **SSO 開關於請求時判斷**（而非在 `urls.py` 匯入時條件式加入 URL）：讓 `override_settings` 測試可直接切換，且 `local_settings.py` 晚於 `common.py` 載入時仍正確。
- **backend 永遠列在 `AUTHENTICATION_BACKENDS`**：social backend 的 `authenticate()` 只在帶 `backend=` 參數時運作，對 `ModelBackend` 帳密驗證與 RPC 無影響；避免 social-core 的 backend 快取在測試中造成狀態問題。
- **以自訂 pipeline 步驟取代 social-core 的 `associate_by_email` 與 `user_details`**：內建版本不檢查 `email_verified`、不處理多筆相同 email，且 `user_details` 預設保護 `email` 欄位不更新，與 FR-9、FR-11 不符。
- **id_token 存在 Django session**（`sso_id_token`）而非 `UserSocialAuth.extra_data`：登出時只需當次 session 的 token；不把 token 長期留在 DB。
- **群組對應採「受管群組」同步**：只動對應表中出現的 Kiwi 群組，避免覆蓋管理員手動設定。`DEFAULT_GROUPS`（`Tester`）建議**不**放入對應表，讓所有 SSO 使用者保有基本權限，對應表只用來額外授予群組（r3）。

## 3. 檔案異動清單

| 動作 | 檔案 | 內容 |
|---|---|---|
| 修改 | `requirements/base.txt` | 新增 `social-auth-app-django==8.2.0`，並 pin 其解析出的 `social-auth-core==<版本>`（依字母序插入） |
| 修改 | `tcms/settings/common.py` | SSO 設定區塊（第 4 節）；`INSTALLED_APPS` 加 `"social_django"`；`AUTHENTICATION_BACKENDS` 加 backend；`MIDDLEWARE` 加例外 middleware |
| 新增 | `tcms/kiwi_auth/sso/__init__.py` | 空 |
| 新增 | `tcms/kiwi_auth/sso/backends.py` | `KeycloakOIDC` backend |
| 新增 | `tcms/kiwi_auth/sso/exceptions.py` | 自訂例外 |
| 新增 | `tcms/kiwi_auth/sso/pipeline.py` | 自訂 pipeline 步驟 |
| 新增 | `tcms/kiwi_auth/sso/middleware.py` | `SSOExceptionMiddleware` |
| 新增 | `tcms/kiwi_auth/sso/utils.py` | `sso_enabled()`, `local_login_enabled()`, `build_idp_logout_url()`, `require_local_login` |
| 新增 | `tcms/kiwi_auth/sso/views.py` | `sso_begin`、`sso_complete`（SSO 開關 + 委派 social_django） |
| 新增 | `tcms/kiwi_auth/sso/urls.py` | begin / complete 兩條路由 |
| 修改 | `tcms/urls.py` | include `tcms.kiwi_auth.sso.urls`（namespace `social`）；`^admin/login/$` 路由（須在 `admin.site.urls` 之前） |
| 修改 | `tcms/kiwi_auth/views.py` | `LoginViewWithCustomTemplate.post`、`PasswordResetView.dispatch`、`Register.dispatch`、新增 `LogoutView`、`AdminLoginRedirect` |
| 修改 | `tcms/kiwi_auth/urls.py` | `tcms-logout` 改用新的 `views.LogoutView`；`passwordreset/*` 四條路由改為受 `local_login_enabled()` 管控 |
| 修改 | `tcms/templates/registration/login.html` | SSO 按鈕（POST 表單）、帳密表單/忘記密碼/註冊連結條件顯示 |
| 修改 | `tcms/templates/navbar.html` | Register、Change password 條件顯示 |
| 新增 | `tcms/kiwi_auth/tests/test_sso.py` | 單元/整合測試 |
| 修改 | `docker-compose.local.yml` | 加 `keycloak` 服務與 web 的 `KIWI_SSO_*` 環境變數 |
| 新增 | `tests/keycloak/kiwitcms-realm.json` | dev realm 匯入檔 |
| 修改 | `docs/source/configuration.rst` | 新增「Keycloak / OpenID Connect SSO」章節（設定表、Keycloak client 設定步驟、break-glass 說明） |
| 修改 | `tcms/locale/en/LC_MESSAGES/django.po` | 依專案流程 `makemessages` 產生新字串（若 CI 要求） |

不修改：任何既有 model、`tcms/rpc/api/auth.py`、`etc/nginx.conf`、`Dockerfile`。

## 4. 設定（`tcms/settings/common.py`）

新增區塊放在 `REGISTRATION_ENABLED` 之後（「You may want to override」區），所有值可由環境變數或 `local_settings.py` 覆寫。布林環境變數解析沿用現有寫法 `os.environ.get(X, "False").lower() == "true"`。

| Django setting | 環境變數 | 預設 | 說明 |
|---|---|---|---|
| `SSO_ENABLED` | `KIWI_SSO_ENABLED` | `False` | FR-1 |
| `SSO_LOCAL_LOGIN_ENABLED` | `KIWI_SSO_LOCAL_LOGIN_ENABLED` | `True`【Q2】 | FR-5；僅 SSO 啟用時有意義 |
| `SSO_AUTO_CREATE_USERS` | `KIWI_SSO_AUTO_CREATE_USERS` | `True`【Q3】 | FR-10 |
| `SSO_ASSOCIATE_BY_EMAIL` | `KIWI_SSO_ASSOCIATE_BY_EMAIL` | `True`【Q4】 | FR-9 |
| `SSO_GROUPS_CLAIM` | `KIWI_SSO_GROUPS_CLAIM` | `"groups"` | FR-13 |
| `SSO_GROUP_MAPPING` | `KIWI_SSO_GROUP_MAPPING`（JSON 字串） | `{}`【Q5】 | `dict[str, list[str]]`；JSON 解析失敗時啟動即拋 `ImproperlyConfigured`。**注意（r3）**：值中出現的 Kiwi 群組即為受管群組；若列入 `DEFAULT_GROUPS` 的群組（如 `Tester`），沒有對應 Keycloak 群組的使用者會在每次登入被移出該群組。建議不列入，文件（`configuration.rst`）須寫明此警告 |
| `SSO_SUPERUSER_GROUPS` | `KIWI_SSO_SUPERUSER_GROUPS`（逗號分隔） | `[]` | FR-14；解析後 strip、去空白項、去開頭 `/` |
| `SSO_LOGOUT_FROM_IDP` | `KIWI_SSO_LOGOUT_FROM_IDP` | `True`【Q6】 | FR-15 |
| `SSO_LOGIN_BUTTON_LABEL` | `KIWI_SSO_LOGIN_BUTTON_LABEL` | `"Keycloak"` | FR-3 |
| `SOCIAL_AUTH_OIDC_OIDC_ENDPOINT` | `KIWI_SSO_OIDC_ENDPOINT` | `""` | realm issuer，例 `https://kc.example.com/realms/kiwitcms`（無結尾 `/`） |
| `SOCIAL_AUTH_OIDC_KEY` | `KIWI_SSO_CLIENT_ID` | `""` | |
| `SOCIAL_AUTH_OIDC_SECRET` | `KIWI_SSO_CLIENT_SECRET` | `""` | |
| `SOCIAL_AUTH_VERIFY_SSL` | `KIWI_SSO_VERIFY_SSL` | `True` | |

固定值（不開放環境變數）：
```python
SOCIAL_AUTH_URL_NAMESPACE = "social"
SOCIAL_AUTH_LOGIN_REDIRECT_URL = "/"            # 對應 core-views-index
SOCIAL_AUTH_LOGIN_ERROR_URL = "/accounts/login/"
SOCIAL_AUTH_INACTIVE_USER_URL = "/accounts/login/"
SOCIAL_AUTH_RAISE_EXCEPTIONS = False
SOCIAL_AUTH_SANITIZE_REDIRECTS = True           # NFR-2
SOCIAL_AUTH_REDIRECT_IS_HTTPS = "runserver" not in sys.argv and "test" not in sys.argv  # 與 SECURE_SSL_REDIRECT 一致
SOCIAL_AUTH_OIDC_USERNAME_KEY = "preferred_username"
SOCIAL_AUTH_PIPELINE = (... 見第 6 節 ...)

INSTALLED_APPS += ["social_django"]   # 放在非 TENANT_APPS 的清單中（"tcms.kiwi_auth" 之前）
AUTHENTICATION_BACKENDS = [
    "django.contrib.auth.backends.ModelBackend",
    "guardian.backends.ObjectPermissionBackend",
    "tcms.kiwi_auth.sso.backends.KeycloakOIDC",
]
MIDDLEWARE: 在 "django.contrib.messages.middleware.MessageMiddleware" 之後插入
    "tcms.kiwi_auth.sso.middleware.SSOExceptionMiddleware"
```

設定合法性：`SSO_ENABLED=True` 但 endpoint / client id / secret 任一為空時，**不**在啟動時失敗（避免整站掛掉），而是在 POST `/login/oidc/` 時拋 `SSOMisconfigured`，由 middleware 轉成登入頁錯誤訊息並寫 ERROR log。

## 5. 介面定義

### 5.1 `tcms/kiwi_auth/sso/utils.py`
```python
def sso_enabled() -> bool: ...             # getattr(settings, "SSO_ENABLED", False)
def local_login_enabled() -> bool: ...     # not sso_enabled() or settings.SSO_LOCAL_LOGIN_ENABLED
def normalize_group(name: str) -> str: ... # strip 後去掉開頭所有 "/"
def require_local_login(view): ...         # decorator：非 local_login_enabled() 時 raise Http404
def build_idp_logout_url(request, id_token: str) -> str | None:
    """
    取 KeycloakOIDC().oidc_config()["end_session_endpoint"]，組出：
      <end_session>?id_token_hint=<id_token>&client_id=<SOCIAL_AUTH_OIDC_KEY>
                   &post_logout_redirect_uri=<request.build_absolute_uri(reverse("tcms-login"))>
    任何例外（連線失敗、discovery 無此欄位）→ 記 WARNING 並回傳 None。
    """
```

### 5.2 `tcms/kiwi_auth/sso/backends.py`
```python
class KeycloakOIDC(social_core.backends.open_id_connect.OpenIdConnectAuth):
    name = "oidc"   # URL /login/oidc/、/complete/oidc/；設定前綴 SOCIAL_AUTH_OIDC_*

    def auth_url(self) -> str:
        # 若 OIDC_ENDPOINT/KEY/SECRET 任一為空 -> raise SSOMisconfigured(self)
        return super().auth_url()

    def request(self, url, method="GET", *args, **kwargs):
        # 呼叫 super().request；捕捉 requests.ConnectionError、requests.Timeout
        # -> raise SSOProviderUnavailable(self)（from e）
        # 不捕捉 HTTPError（交由 social-core 既有邏輯轉為 AuthException 系列）
```

### 5.3 `tcms/kiwi_auth/sso/exceptions.py`
全部繼承 `social_core.exceptions.AuthException`，`__str__` 回傳翻譯後的使用者訊息（`gettext`）：

| 類別 | 訊息（en，需 i18n） | 對應 |
|---|---|---|
| `SSOMisconfigured` | "Single sign-on is not configured correctly. Please contact an administrator." | 設定缺漏 |
| `SSOProviderUnavailable` | "Unable to connect to the login service. Please try again later." | FR-17 / AC-36 |
| `SSOAmbiguousEmail` | "More than one account uses this email address. Please contact an administrator." | AC-16 |
| `SSOAccountNotProvisioned` | "You don't have a Kiwi TCMS account yet. Please contact an administrator." | AC-20 |
| `SSOAccountPendingApproval` | "Your account has been created, but you need an administrator to activate it" （沿用現有字串） | AC-19 |
| `SSOAccountInactive` | "Your account is disabled. Please contact an administrator." | AC-23 |

### 5.4 `tcms/kiwi_auth/sso/middleware.py`
```python
class SSOExceptionMiddleware(social_django.middleware.SocialAuthExceptionMiddleware):
    def process_exception(self, request, exception):
        # 僅處理 SocialAuthBaseException（含上表）：
        #   logger.warning("SSO login failed: %s sub=%s", type(exception).__name__, request.session.get("sso_pending_sub"))
        #   SSOMisconfigured 用 logger.error
        #   不得 log token / secret / 例外中可能含 token 的 response body
        # 之後交給 super()：加 messages.error(str(exception)) 並 302 至 SOCIAL_AUTH_LOGIN_ERROR_URL
    def raise_exception(self, request, exception) -> bool:
        return False   # 即使 DEBUG=True 也轉成訊息，便於本機驗收
    def get_message(self, request, exception) -> str:
        # 本模組自訂例外回 str(exception)；其他 social-core 例外（AuthCanceled、AuthStateMissing、
        # AuthStateForbidden、AuthTokenError、AuthFailed…）一律回
        # gettext("Login with single sign-on failed. Please try again.")，避免洩漏內部細節
```
logger 名稱：`"tcms.kiwi_auth.sso"`。
（405 / CSRF 403 不是 SocialAuth 例外，不經此 middleware，維持 Django 預設回應。）

### 5.5 `tcms/kiwi_auth/sso/urls.py` 與 `tcms/kiwi_auth/sso/views.py`
```python
# urls.py
app_name = "social"
urlpatterns = [
    re_path(r"^login/(?P<backend>[^/]+)/$",    views.sso_begin,    name="begin"),
    re_path(r"^complete/(?P<backend>[^/]+)/$", views.sso_complete, name="complete"),
]
```
```python
# views.py
def sso_begin(request, backend):
    # 1. 非 sso_enabled() -> raise Http404（先於方法檢查，故 SSO 停用時 GET 也回 404，符合 AC-1）
    # 2. return social_django.views.auth(request, backend)
    #    social-auth-app-django 8.2.0 的 auth view 為 @require_POST：GET -> 405（AC-4a）
    # 不可加 @csrf_exempt：CSRF 由全域 CsrfViewMiddleware 檢查，無 token 的 POST -> 403（AC-4a）
    # next 由 POST body 的 "next" 欄位帶入（social_django 從 request.POST/GET 的 "next" 存入 session）

@csrf_exempt   # 與 social_django.views.complete 一致；Keycloak 回呼為 GET，不帶 CSRF token
def sso_complete(request, backend):
    # 非 sso_enabled() -> raise Http404；否則 return social_django.views.complete(request, backend)
```
- 不 include `social_django.urls`，以免開放 disconnect 端點。
- **不提供任何 GET 版本的登入入口**（team lead 決策 r2）。
- 兩個 view 需加 `# pylint: disable=missing-permission-required`（沿用 kiwi 自訂 pylint 檢查慣例）。
- 實作時以套件原始碼確認：若 8.2.0 的 `auth` view 讀取 `next` 只看 `request.GET`，則表單 `action` 改為 `{% url 'social:begin' 'oidc' %}?next={{ next|urlencode }}` 並同時保留 hidden 欄位；兩種方式皆為 POST，不影響 AC。

`tcms/urls.py`：
```python
re_path(r"^admin/login/$", auth_views.AdminLoginRedirect.as_view()),   # 放在 admin.site.urls 之前
re_path(r"", include("tcms.kiwi_auth.sso.urls", namespace="social")),
```

### 5.6 `tcms/kiwi_auth/views.py` 異動
```python
class LoginViewWithCustomTemplate(views.LoginView):
    def post(self, request, *args, **kwargs):
        if not local_login_enabled(): return HttpResponseForbidden()      # AC-9
        return super().post(request, *args, **kwargs)
    def get_context_data(self, **kwargs):
        # 加入 sso_enabled、local_login_enabled、sso_login_label 供樣板使用

class PasswordResetView(...):       # dispatch: 非 local_login_enabled() -> Http404
class Register(View):               # dispatch: sso_enabled() -> Http404（FR-7）

class LogoutView(contrib_auth_views.LogoutView):   # 取代 urls.py 中直接使用 contrib LogoutView
    next_page = reverse_lazy("tcms-login")
    def post(self, request, *args, **kwargs):
        id_token = request.session.get("sso_id_token")         # 必須在 logout 前取出
        response = super().post(request, *args, **kwargs)     # 清 session
        if sso_enabled() and settings.SSO_LOGOUT_FROM_IDP and id_token:
            url = build_idp_logout_url(request, id_token)
            if url: return HttpResponseRedirect(url)
        return response

class AdminLoginRedirect(View):
    def get(self, request):
        if sso_enabled():   # 302 至 tcms-login，保留原 query string（含 next）
            ...
        return admin.site.login(request)   # SSO 停用時維持原 admin 登入
    post = get  # POST 同邏輯：SSO 啟用時同樣 302，避免繞過
```
`passwordreset/done|confirm|complete` 三個 contrib view 也需受管控：在 `kiwi_auth/urls.py` 以 `require_local_login(view)` 包裝。

### 5.7 樣板
`registration/login.html`：
- `{% block login_form %}` 外層包 `{% if local_login_enabled %}`。
- `{% block custom_login %}` 之前新增 `{% block sso_login %}`：`{% if sso_enabled %}` 顯示**帶 CSRF token 的 POST 表單**（r2；不可用 `<a href>`，GET 會回 405）：
  ```django
  <form method="post" action="{% url 'social:begin' 'oidc' %}" id="sso-login-form">
    {% csrf_token %}
    <input type="hidden" name="next" value="{{ next }}">
    <button type="submit" class="btn btn-default btn-lg" id="sso-login">
      {% blocktrans %}Log in with {{ sso_login_label }}{% endblocktrans %}
    </button>
  </form>
  ```
  - 此表單與帳密表單是**兩個獨立 `<form>`**，不可巢狀（帳密表單在 `login_form` block 內，SSO 表單放在其後）。
  - `next` 沿用帳密表單相同來源（`LoginView` 提供的 `{{ next }}`）；Django 自動 escape。站外網址由 `SOCIAL_AUTH_SANITIZE_REDIRECTS` 擋掉（AC-6）。
  - AC-3「頁面含連到 `/login/oidc/` 的按鈕」以表單 `action="/login/oidc/"` + submit 按鈕文字驗證。
- Register 連結條件改為 `SETTINGS.REGISTRATION_ENABLED and not SETTINGS.SSO_ENABLED`。
- `{% block forgot_password %}` 內容包 `{% if local_login_enabled %}`。

`navbar.html`：
- 「Change password」包 `{% if user.has_usable_password %}`（FR-16）。
- 「Register」條件同上。
- 導覽列未登入時的「Login」連結維持指向 `tcms-login`（GET 登入頁），**不**直接連 `/login/oidc/`。

### 5.8 Session 鍵
| key | 寫入者 | 用途 |
|---|---|---|
| `sso_id_token` | pipeline `store_id_token` | 登出 `id_token_hint`；同時作為「本 session 為 SSO 登入」的判斷依據（AC-31） |
| `sso_pending_sub` | pipeline `remember_sub` | 僅供失敗時 log；成功登入後由 `store_id_token` 刪除 |

## 6. Pipeline（`SOCIAL_AUTH_PIPELINE`）

```python
SOCIAL_AUTH_PIPELINE = (
    "social_core.pipeline.social_auth.social_details",
    "social_core.pipeline.social_auth.social_uid",           # uid = sub
    "tcms.kiwi_auth.sso.pipeline.remember_sub",
    "social_core.pipeline.social_auth.auth_allowed",
    "social_core.pipeline.social_auth.social_user",          # FR-8：以 sub 找已綁定帳號
    "tcms.kiwi_auth.sso.pipeline.associate_by_verified_email",  # FR-9
    "tcms.kiwi_auth.sso.pipeline.require_provisioned_user",     # FR-10 JIT 關閉
    "social_core.pipeline.user.get_username",                # 衝突時自動加後綴（AC-18）
    "social_core.pipeline.user.create_user",                 # unusable password
    "tcms.kiwi_auth.sso.pipeline.initiate_new_user",         # DEFAULT_GROUPS、is_staff、AUTO_APPROVE、signal
    "social_core.pipeline.social_auth.associate_user",       # 建 UserSocialAuth(sub)
    "social_core.pipeline.social_auth.load_extra_data",
    "tcms.kiwi_auth.sso.pipeline.sync_profile",              # FR-11
    "tcms.kiwi_auth.sso.pipeline.sync_groups",               # FR-13, FR-14
    "tcms.kiwi_auth.sso.pipeline.deny_inactive",             # FR-10 待核准 / FR-12
    "tcms.kiwi_auth.sso.pipeline.store_id_token",
)
```

步驟簽章一律為 social-core 慣例 `def step(strategy, backend, details, response, user=None, is_new=False, *args, **kwargs) -> dict | None`。`response` 為 token response 合併 userinfo 後的 dict（含 `id_token`、`email_verified`、群組 claim）。

| 步驟 | 虛擬碼 |
|---|---|
| `remember_sub` | `strategy.session_set("sso_pending_sub", kwargs["uid"])` |
| `associate_by_verified_email` | `if user or not settings.SSO_ASSOCIATE_BY_EMAIL: return`；`email = details.get("email")`；`if not email or response.get("email_verified") is not True: return`；`qs = User.objects.filter(email__iexact=email)`；`count==0 → return`；`count>1 → raise SSOAmbiguousEmail(backend)`；`return {"user": qs.get(), "is_new": False}` |
| `require_provisioned_user` | `if user is None and not settings.SSO_AUTO_CREATE_USERS: raise SSOAccountNotProvisioned(backend)` |
| `initiate_new_user` | `if not is_new: return`；`initiate_user_with_default_setups(user)`（沿用 `tcms.utils.permissions`）；`user.is_active = settings.AUTO_APPROVE_NEW_USERS; user.save(update_fields=["is_active"])`；`USER_REGISTERED_SIGNAL.send(sender=backend.__class__, request=strategy.request, user=user)` |
| `sync_profile` | 對 (`first_name`,`given_name`), (`last_name`,`family_name`), (`email`,`email`)：claim 值非空且不同才設定；有變更才 `save(update_fields=...)`。不動 username |
| `sync_groups` | `kc = {normalize_group(g) for g in response.get(settings.SSO_GROUPS_CLAIM) or [] if isinstance(g, str)}`；`mapping = settings.SSO_GROUP_MAPPING`；`managed = ∪ mapping.values()`；`wanted = ∪ mapping[k] for k in kc if k in mapping`；`existing = Group.objects.filter(name__in=managed)`；對 `managed - existing names` 每個記 warning（AC-27）；`user.groups.add(*[g for g in existing if g.name in wanted])`；`user.groups.remove(*[g for g in existing if g.name not in wanted])`；若 `settings.SSO_SUPERUSER_GROUPS` 非空：`new = bool(kc & set(SSO_SUPERUSER_GROUPS))`，不同時更新 `is_superuser` |
| `deny_inactive` | `if not user.is_active: raise SSOAccountPendingApproval(backend) if is_new else SSOAccountInactive(backend)`（此時 DB 異動已保留：新帳號與綁定存在，供管理員啟用） |
| `store_id_token` | `strategy.session_set("sso_id_token", response.get("id_token"))`；`strategy.session_pop("sso_pending_sub")` |

注意：
- `social_core.pipeline.social_auth.social_user` 在找到的 `UserSocialAuth` 屬於其他已登入使用者時會拋 `AuthAlreadyAssociated`，由 middleware 處理即可。
- social-core 在 pipeline 完成後對 `is_active=False` 的使用者也會導向 `INACTIVE_USER_URL`，但不給訊息；`deny_inactive` 先拋例外確保有訊息。
- Keycloak 預設 ID token 已含 `email_verified`；群組需 client 加 Group Membership mapper（第 8 節）。

## 7. 關鍵流程與錯誤處理

| 情境 | 產生點 | 處理 | AC |
|---|---|---|---|
| SSO 停用卻打 `/login/oidc/`（任何方法）、`/complete/oidc/` | `sso_begin/complete` | 404 | AC-1 |
| SSO 啟用，GET `/login/oidc/` | `social_django.views.auth` 的 `@require_POST` | 405，不產生 state、不導向 Keycloak | AC-4a |
| SSO 啟用，POST `/login/oidc/` 無/錯 CSRF token | `CsrfViewMiddleware` | 403（Django 預設 CSRF 失敗頁），不產生 state | AC-4a |
| 設定缺漏 | `KeycloakOIDC.auth_url` | `SSOMisconfigured` → ERROR log + 登入頁訊息 | — |
| 使用者取消 / Keycloak `error=` | social-core `AuthCanceled`/`AuthFailed` | middleware → 通用訊息 | AC-34 |
| state 缺失/不符 | `AuthStateMissing`/`AuthStateForbidden` | 同上 | AC-35 |
| Keycloak 連不上/逾時 | `KeycloakOIDC.request` | `SSOProviderUnavailable` | AC-36 |
| ID token 驗證失敗 | social-core `AuthTokenError` | 通用訊息 | AC-37 |
| 業務規則拒絕 | pipeline 自訂例外 | 對應訊息 | AC-16/19/20/23 |
| 登出時 discovery 失敗 | `build_idp_logout_url` 回 None | 退回本地登出（302 登入頁） | — |
| Keycloak 故障且本地登入已關閉（管理員被鎖在外） | 營運 | Break-glass：設 `KIWI_SSO_LOCAL_LOGIN_ENABLED=True` 重啟容器，以本地超級使用者登入（`manage.py createsuperuser`/`changepassword` 仍可用）。寫入 `configuration.rst` | — |

## 8. 本機開發環境（FR-20）

### 8.1 `docker-compose.local.yml`（覆蓋檔，與 `docker-compose.yml` 疊加）
```yaml
services:
  web:
    image: kiwitcms:local
    pull_policy: never
    depends_on: [db, keycloak]
    environment:
      KIWI_SSO_ENABLED: "True"
      KIWI_SSO_OIDC_ENDPOINT: http://keycloak:8080/realms/kiwitcms
      KIWI_SSO_CLIENT_ID: kiwitcms
      KIWI_SSO_CLIENT_SECRET: <見 tests/keycloak/kiwitcms-realm.json>   # dev only；值須與 realm 檔中 client secret 一致
      KIWI_SSO_GROUP_MAPPING: '{"kiwi-admins": ["Administrator"]}'   # r3：不列 Tester，Tester 保持非受管
      KIWI_SSO_SUPERUSER_GROUPS: kiwi-admins
  keycloak:
    container_name: kiwi_keycloak
    image: quay.io/keycloak/keycloak:26.4      # 實作時 pin 至當時最新 26.x 的確切 tag
    command: start-dev --import-realm
    environment:
      KC_BOOTSTRAP_ADMIN_USERNAME: <見 docker-compose.local.yml（dev only）>
      KC_BOOTSTRAP_ADMIN_PASSWORD: <見 docker-compose.local.yml（dev only）>
      KC_HOSTNAME: http://localhost:8180
      KC_HOSTNAME_BACKCHANNEL_DYNAMIC: "true"
      KC_HTTP_ENABLED: "true"
    ports: ["8180:8080"]
    volumes:
      - ./tests/keycloak/kiwitcms-realm.json:/opt/keycloak/data/import/kiwitcms-realm.json:Z
```
關鍵：瀏覽器走 `http://localhost:8180`、Kiwi 容器走 `http://keycloak:8080`。`KC_HOSTNAME` 固定前台網址（issuer、authorization、end_session 皆為 `localhost:8180`），`KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true` 讓 discovery 中的 token / userinfo / jwks 端點使用請求來源主機（`keycloak:8080`），因此 issuer 驗證一致且容器內可連線。Keycloak dev 模式使用內建 H2，不需資料庫。

群組對應（r3）：只有 `Administrator` 是受管群組；`Tester` 由 `DEFAULT_GROUPS` 在建立帳號時給予，且不受 `sync_groups` 影響，因此所有 SSO 使用者（含無 Keycloak 群組的 carol）都保有 `Tester`。

### 8.2 `tests/keycloak/kiwitcms-realm.json`
- realm：`kiwitcms`，`sslRequired: "none"`（僅 dev）。
- client：`clientId=kiwitcms`、confidential（`publicClient=false`、`secret=<見 tests/keycloak/kiwitcms-realm.json>`，dev 專用值只定義在該檔，並須與 §8.1 的 `KIWI_SSO_CLIENT_SECRET` 一致）、`standardFlowEnabled=true`、其他 flow 關閉；`redirectUris=["https://localhost/complete/oidc/", "https://localhost:4343/complete/oidc/"]`；`attributes."post.logout.redirect.uris"="https://localhost/accounts/login/##https://localhost:4343/accounts/login/"`；`webOrigins=["+"]`。
- protocol mapper：`oidc-group-membership-mapper`，`claim.name=groups`、`full.path=false`、`id.token.claim/access.token.claim/userinfo.token.claim=true`。
- groups：`kiwi-admins`、`kiwi-testers`。`kiwi-testers` **不在**本機對應表中（r3），保留它只是為了驗證「未對應的 Keycloak 群組不影響 Kiwi 群組」，以及讓 `groups` claim 有非空的未對應值。
- users（皆 `enabled=true`、`emailVerified=true`、密碼 non-temporary）：
  - `alice` / `alice@example.com` / 群組 `kiwi-testers`（未對應）→ 預期 Kiwi 群組：`Tester`
  - `bob` / `bob@example.com` / 群組 `kiwi-admins` → 預期 Kiwi 群組：`Tester` + `Administrator`，`is_superuser=True`
  - `carol` / `carol@example.com` / 無群組 → 預期 Kiwi 群組：`Tester`
  - 密碼：見 `tests/keycloak/kiwitcms-realm.json`（dev only）

### 8.3 使用方式（寫入 `configuration.rst` 開發小節）
```
docker build -t kiwitcms:local .
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d
docker exec -it kiwi_web /Kiwi/manage.py initial_setup     # 首次
瀏覽 https://localhost/accounts/login/ → 按「Log in with Keycloak」（POST 表單）
```

### 8.4 正式環境 Keycloak client 設定（文件內容要點）
Client authentication ON、Standard flow ON；Valid redirect URI `https://<kiwi-host>/complete/oidc/`；Valid post logout redirect URI `https://<kiwi-host>/accounts/login/`；新增 Group Membership mapper（claim `groups`、Full group path OFF、加入 ID token 與 userinfo）；Kiwi 端設 `KIWI_SSO_*`。設定 `KIWI_SSO_GROUP_MAPPING` 時不要把 `DEFAULT_GROUPS` 的群組列入（見 §4 注意事項）。

## 9. 測試設計要點（給 developer / tester）
- 單元測試以 `django.test.TestCase` + `override_settings`；不連真 Keycloak。
- Pipeline 步驟以直接呼叫函式測試（傳入假的 `strategy`、`backend`、`details`、`response`）。
- 完整回呼流程：mock `KeycloakOIDC.oidc_config`（回傳含各端點的 dict）、`request_access_token`、`user_data`、`validate_and_return_id_token`（使用 `unittest.mock`，不新增依賴）。步驟：**POST** `/login/oidc/`（data 含 `next`）取得 302 與 session 中的 state，再 GET `/complete/oidc/?code=x&state=<state>`。
- Django 測試 `Client` 預設不檢查 CSRF，所以 AC-4 的一般流程直接 POST 即可；AC-4a 的「缺 CSRF → 403」須用 `Client(enforce_csrf_checks=True)`。AC-4 若要驗「含有效 CSRF token」，用 `enforce_csrf_checks=True`，先 GET `/accounts/login/` 取得 `csrftoken` cookie，再以 `csrfmiddlewaretoken` 欄位送出。
- AC-41 為手動 / docker 煙霧測試；可順便檢查 §8.2 列出的三位測試使用者預期 Kiwi 群組。

## 10. FR → 設計元件對應

| FR | 設計元件 |
|---|---|
| FR-1 | `SSO_ENABLED`；`sso_begin/complete` 404；`login.html` 條件 |
| FR-2 | §4 設定表；`KeycloakOIDC`（discovery） |
| FR-3 | `login.html` `sso_login` block（POST 表單 + `csrf_token`）；`get_context_data`；`sso_begin`（委派 `@require_POST` 的 `social_django.views.auth`）；`CsrfViewMiddleware` |
| FR-4 | `social_django.views.complete`；`SOCIAL_AUTH_LOGIN_REDIRECT_URL`、`SANITIZE_REDIRECTS` |
| FR-5 | `local_login_enabled()`；`LoginViewWithCustomTemplate.post`；`PasswordResetView.dispatch`；`require_local_login`；樣板 |
| FR-6 | `AdminLoginRedirect` + `tcms/urls.py` |
| FR-7 | `Register.dispatch`；`login.html`、`navbar.html` 條件 |
| FR-8 | `UserSocialAuth`；`social_user` |
| FR-9 | `associate_by_verified_email`；`SSO_ASSOCIATE_BY_EMAIL` |
| FR-10 | `require_provisioned_user`；`get_username`/`create_user`；`initiate_new_user`；`deny_inactive` |
| FR-11 | `sync_profile` |
| FR-12 | `deny_inactive` |
| FR-13 | `sync_groups`；`SSO_GROUPS_CLAIM`、`SSO_GROUP_MAPPING` |
| FR-14 | `sync_groups`；`SSO_SUPERUSER_GROUPS` |
| FR-15 | `LogoutView`；`store_id_token`；`build_idp_logout_url` |
| FR-16 | `navbar.html` `has_usable_password` |
| FR-17 | `exceptions.py`；`SSOExceptionMiddleware`；`KeycloakOIDC.request/auth_url` |
| FR-18 | `SSOExceptionMiddleware` logging |
| FR-19 | 保留 `ModelBackend`；不改 `rpc/api/auth.py` |
| FR-20 | `docker-compose.local.yml`；`tests/keycloak/kiwitcms-realm.json` |

## 11. 實作順序建議
1. `requirements/base.txt` 加套件；`common.py` 設定、`INSTALLED_APPS`、backend、middleware；確認 `manage.py migrate` 產生 `social_django` 表、既有測試全綠（AC-2）。
2. `sso/` 套件：`utils.py`、`exceptions.py`、`backends.py`、`views.py`、`urls.py`、`middleware.py`；`tcms/urls.py` 掛載。
3. `pipeline.py` 各步驟 + 單元測試（AC-13~29）。
4. `kiwi_auth/views.py`、`urls.py`、樣板異動 + 測試（AC-1, 3, 4, 4a, 5~12, 30~33）。
5. 錯誤處理測試（AC-34~38）、RPC 測試（AC-39~40）。
6. `docker-compose.local.yml`、realm 匯入檔，手動跑 AC-41。
7. `docs/source/configuration.rst` 文件、i18n 字串。
