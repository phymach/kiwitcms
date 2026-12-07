# Keycloak SSO 測試報告

> **第 3 輪（r3/r4 同步）**：新增 r3 群組預期測試（alice=Tester、bob=Administrator+Tester 且 superuser、carol=Tester；compose 對應表與 realm 使用者檢查）。AC-42 改為從 realm 檔讀取 secret/密碼後掃描整個 repo（無文件例外）：只出現在 `docker-compose.local.yml` 與 `tests/keycloak/kiwitcms-realm.json`。`tcms.kiwi_auth` 240 個測試全部通過（0 失敗）。AC-41 已由 developer 在 Docker 實跑（腳本化）：alice=[Tester]、bob=[Administrator,Tester]+superuser、carol=[Tester]；本人未重跑。

> **第 2 輪（複測）**：BUG-1 已修正（commit e7358d30d）。重跑 `tcms.kiwi_auth` 全部 235 個測試（含 developer 的 test_sso.py 與 test_sso_acceptance.py 104 個）：235 通過、0 失敗。AC-4a 現為通過；42 條 AC 中 41 條通過、AC-41 未執行（見下）。下方為第 1 輪原文，BUG-1 狀態已更新。
> 另：developer 指出 AC-42 掃描會掃到本報告引用的 dev secret，本報告不含任何 dev secret / dev 密碼字串。
>
> 第 1 輪（spec r2 / design）。測試者：tester。日期：2026-12-07
> 測試檔：`tcms/kiwi_auth/tests/test_sso_acceptance.py`（104 個測試，tester 撰寫）；developer 的 `tcms/kiwi_auth/tests/test_sso.py` 一併執行。

## 總結

- 驗收測試 `test_sso_acceptance.py`：通過 103 / 失敗 1（BUG-1）。
- 回歸（AC-2）：`tcms.kiwi_auth` + `tcms.core` + `tcms.rpc.tests.test_auth` 共 300 個測試（含 developer 的 `test_sso.py` 與本報告的 104 個）：失敗 1（BUG-1）、錯誤 3（`tcms.core.tests.test_collectstatic`，Windows 無建立 symlink 權限 `WinError 1314`，與本功能無關，屬環境問題）、skipped 1。
- AC 狀態：42 條中 通過 40、失敗 1（AC-4a 的「停用時順序」子條件）、未執行 1（AC-41）。

## 執行方式與環境

- Python 3.14.5、Django 6.1.3、social-auth-app-django 8.2.0 / social-auth-core 7.3.0，venv 在 scratchpad，不在 repo 內。
- 因本機沒有 npm 建置出的 patternfly 靜態檔，`tcms.tests.storage.RaiseWhenFileNotFound` 會讓所有渲染頁面的測試丟 `RuntimeError`（與本功能無關，既有測試同樣受影響）。測試時使用 repo 外的 settings 包裝（`from tcms.settings.test import *` 並把 staticfiles backend 換成 `StaticFilesStorage`）：
  ```
  PYTHONPATH=<scratchpad>/tsettings python manage.py test tcms.kiwi_auth.tests.test_sso_acceptance --settings=sso_test_settings --noinput
  ```
  在已完成 `npm install` 的環境可直接用 `--settings=tcms.settings.test`。
- Keycloak 以 `FakeKeycloak` 模擬（取代 social-core 的 HTTP session：discovery / jwks / token / userinfo）。ID token 是真的 RS256 JWT（拋棄式金鑰簽章），所以簽章、`iss`、`aud`、`exp`、`nonce`、`state` 驗證都是真的在跑，不是 mock 掉驗證函式。

## 逐條 AC 結果

| AC | 結果 | 對應測試（類別.方法，皆在 test_sso_acceptance.py） |
|---|---|---|
| AC-1 | 通過 | TestSSODisabled.test_ac1_* （登入頁無按鈕、GET/POST `/login/oidc/`、GET `/complete/oidc/` 皆 404；預設 `SSO_ENABLED=False`；註冊頁、admin 登入頁、登出行為不變） |
| AC-2 | 通過 | 既有 `tcms.kiwi_auth` 全部測試通過（含 SSO 預設停用）；另跑 `tcms.core`、`rpc test_auth` 無新增失敗 |
| AC-3（r2：表單 action 與按鈕文字） | 通過 | TestLoginPage.test_ac3_*（`<form method=POST action=/login/oidc/>` + CSRF token + 文字 `Log in with Keycloak`；自訂 label；`next` 隱藏欄位） |
| AC-4（POST） | 通過 | TestBeginLogin.test_ac4_post_with_csrf_redirects_to_keycloak（`enforce_csrf_checks=True`、帶 CSRF、`next=/plan/search/` -> 302 至 authorization endpoint，含 client_id、response_type=code、scope 含 openid、state、nonce、redirect_uri=`https://testserver/complete/oidc/`；redirect 不含 client secret） |
| AC-4a | 通過（第 2 輪；第 1 輪失敗） | 通過：GET -> 405 且無 Location、無 discovery 呼叫、session 無 state；POST 無 CSRF / 無 cookie / 錯誤 token -> 403 且無 Location、session 無 state；SSO 停用時 GET 及帶 CSRF 的 POST -> 404。**失敗：SSO 停用時，不帶 CSRF token 的 POST 回 403，不是 404**（BUG-1） |
| AC-5 | 通過 | TestCallbackSuccess.test_ac5_*（有 next -> 302 `/plan/search/`；無 next -> `/`；已登入且能開 Dashboard） |
| AC-6 | 通過 | test_ac6_open_redirect_is_blocked（`https://evil…/`、`//evil…/`、`http://evil…/plan/` 皆導向 `/`） |
| AC-7 | 通過 | TestLoginPage.test_ac7_*（本地帳密登入、忘記密碼頁可用） |
| AC-8 | 通過 | test_ac8_local_login_disabled_page |
| AC-9 | 通過 | test_ac9_local_login_post_forbidden（403、未登入） |
| AC-10 | 通過 | test_ac10_password_reset_is_404（reset / done / complete / confirm 皆 404） |
| AC-11 | 通過 | test_ac11_*（GET、POST、本地登入停用時皆 302 `/accounts/login/?next=/admin/`） |
| AC-12 | 通過 | test_ac12_*（`REGISTRATION_ENABLED=True` 下 GET/POST register 404、未建立帳號、登入頁/導覽列無 Register） |
| AC-13 | 通過 | TestAccountMapping.test_ac13_*（以 sub 找回帳號，username/email 改變不建新帳號） |
| AC-14 | 通過 | test_ac14_*（`Alice@Example.com` 對 `alice@example.com`、綁定到原帳號、不建新帳號；`ASSOCIATE_BY_EMAIL=False` 時不綁定） |
| AC-15 | 通過 | test_ac15_*（`email_verified=false` 與缺 claim 皆不綁定；JIT 開則建新帳號，JIT 關則拒絕） |
| AC-16 | 通過 | test_ac16_duplicate_email_is_rejected（顯示 "More than one account…"，帳號數與綁定皆不變） |
| AC-17 | 通過 | test_ac17_*（is_active/is_staff、Tester、unusable password、USER_REGISTERED_SIGNAL 剛好一次；第二次登入不再建立/不再送 signal） |
| AC-18 | 通過 | test_ac18_username_conflict_gets_suffix |
| AC-19 | 通過 | test_ac19_*（建立但停用、未登入、顯示 "activate"；啟用後可登入） |
| AC-20 | 通過 | test_ac20_*（User 數不變、無綁定、顯示 contact an administrator；管理員預建且 email 相符者仍可登入） |
| AC-21 | 通過 | test_ac21_profile_is_synced |
| AC-22 | 通過 | test_ac22_missing_claim_does_not_overwrite |
| AC-23 | 通過 | test_ac23_*（以 sub 綁定、以 email 對應兩種路徑皆顯示 "disabled"） |
| AC-24 | 通過 | TestGroupMapping.test_ac24_group_is_added |
| AC-25 | 通過 | test_ac25（移出受管群組，`Tester` 與手動加入的群組不變） |
| AC-26 | 通過 | test_ac26_*（`/kiwi-admins` 等價；`/other/kiwi-admins` 不誤判） |
| AC-27 | 通過 | test_ac27（登入成功、log 含 `Ghost` warning、未建立 Ghost 群組） |
| AC-28 | 通過 | test_ac28_*（屬於 -> True；不屬於 -> False；完整路徑） |
| AC-29 | 通過 | test_ac29_empty_setting_keeps_superuser |
| AC-30 | 通過 | TestLogout.test_ac30_*（Kiwi session 清除；302 至 end_session，`id_token_hint`=登入時的 ID token、`client_id`、`post_logout_redirect_uri`；https 請求時為 https；discovery 無 end_session 時退回登入頁並記 warning） |
| AC-31 | 通過 | test_ac31_*（`client.login` 與表單登入後登出皆 302 `/accounts/login/`，且完全沒有呼叫 Keycloak） |
| AC-32 | 通過 | test_ac32_idp_logout_disabled |
| AC-33 | 通過 | test_ac33_*（SSO 帳號無 Change password；本地帳號有；SSO 停用時本地帳號有） |
| AC-34 | 通過 | TestErrors.test_ac34_*（`error=access_denied`、帶 error_description；302 至登入頁、顯示通用訊息、不洩漏 Keycloak 細節、非 500） |
| AC-35 | 通過 | test_ac35_*（錯誤 state、缺 state、未先 begin、callback 重放、他人瀏覽器的 state） |
| AC-36 | 通過 | test_ac36_*（discovery 連線失敗/逾時、token 連線失敗/逾時、userinfo、jwks 連線失敗 -> "Unable to connect to the login service"）；token 端點 HTTP 400 亦非 500 |
| AC-37 | 通過 | test_ac37_*（aud 不符、簽章錯誤、過期、iss 不符、nonce 不符/缺失、alg=none 未簽章 token、userinfo 的 sub 與 ID token 不同） |
| AC-38 | 通過 | test_ac38_warning_logged_without_secrets（4 種錯誤皆有 `tcms.kiwi_auth.sso` WARNING；所有 WARNING 以上 log（含 traceback）不含 client secret、access token、ID token）。備註見風險 2 |
| AC-39 | 通過 | TestRPC.test_ac39（SSO 啟用，本地登入開/關兩種設定，JSON-RPC `Auth.login` 回傳 session id） |
| AC-40 | 通過 | TestRPC.test_ac40（SSO 建立的帳號，任意密碼/空字串/雜湊字串皆失敗 "Wrong username or password"） |
| AC-41 | **未執行** | 此機器有 Docker（29.10.1）與本地映像 `kiwitcms:local`，但 `docker pull quay.io/keycloak/keycloak:26.8.2` 失敗（`Get "https://quay.io/v2/": context deadline exceeded`，無法連到 quay.io），Keycloak 容器無法啟動。已做的替代驗證（靜態）：realm 檔 `tests/keycloak/kiwitcms-realm.json` 的 client 為 confidential、standard flow only、redirect URI 與 post-logout redirect URI、`groups` mapper（full.path=false）、群組 kiwi-admins/kiwi-testers、使用者 alice/bob/carol 皆 `emailVerified=true`、密碼 non-temporary 皆符合 design 8.2；`docker-compose.local.yml` 與 design 8.1 相符。**需在有網路的機器手動跑一次 AC-41**（另需注意 `kiwitcms:local` 映像是否已含 SSO 程式碼，需重新 `docker build -t kiwitcms:local .`） |
| AC-42 | 通過 | TestNoSecretsInRepo（dev client secret 與 dev 使用者密碼（測試從 realm 匯入檔讀取，測試檔不含字面值）掃描整個 repo（不含 .git/node_modules），只出現在 `docker-compose.local.yml` 與 `tests/keycloak/kiwitcms-realm.json`（含規格/設計/本報告在內的文件已無例外）；settings 的 `SOCIAL_AUTH_OIDC_SECRET` 預設為空；`docker-compose.yml` 等未含 `KIWI_SSO_CLIENT_SECRET`） |

附帶（非 AC）：NFR-5 discovery 只打一次（TestBeginLogin.test_nfr5_discovery_is_cached）、state/nonce 每次不同、設定缺漏顯示訊息並寫 ERROR log、設定解析（`KIWI_SSO_GROUP_MAPPING` JSON 錯誤啟動即 `ImproperlyConfigured`、`KIWI_SSO_SUPERUSER_GROUPS` strip/去 `/`、預設值）皆通過。

## 修正單

### BUG-1（低，已修正）SSO 停用時，無 CSRF token 的 POST `/login/oidc/` 回 403 而非 404
- 對應：spec r2 AC-4a「SSO 停用時 GET /login/oidc/ 仍回 404（檢查順序：404 -> 405/403）」；FR-1「SSO 相關 URL 回 404」。
- 重現：
  ```
  python manage.py test tcms.kiwi_auth.tests.test_sso_acceptance.TestBeginLogin.test_ac4a_disabled_checks_404_before_405_and_403 --settings=<test settings> --noinput
  ```
  內容：`override_settings(SSO_ENABLED=False)`，`Client(enforce_csrf_checks=True).post("/login/oidc/")`。
- 預期：404。實際：403（`AssertionError: 404 != 403`）。
- 相關檔案：`tcms/kiwi_auth/sso/views.py` `sso_begin`（第 9-16 行）。原因：`social_django.views.auth` 的 CSRF 檢查由 `CsrfViewMiddleware.process_view` 在進入 `sso_begin` 之前執行，所以 `sso_enabled()` 的 404 沒機會先跑。
- 影響：僅是資訊洩漏程度的差異（停用時能從 403 推知該路由存在），無功能性影響。
- 建議修法：`sso_begin` 加 `@csrf_exempt`，先檢查 `sso_enabled()` -> 404，再以 `csrf_protect(social_views.auth)(request, backend)` 呼叫；啟用時缺 token 仍須 403、GET 仍須 405（`test_ac4a_post_without_csrf_token_is_403`、`test_ac4a_get_is_405_and_no_state` 已覆蓋）。若 developer/lead 認為不需要，改由 spec 放寬此子條件即可（這是需求的取捨，不是實作 bug）。
- 狀態：**已修正**（第 2 輪複測通過；`SSOBegin` 先檢查 SSO_ENABLED -> 404，再 `csrf_protect`；啟用時缺 token 仍 403、GET 仍 405）。

## 其他風險 / 觀察

1. AC-4 的 `redirect_uri` 以 https 開頭取決於 `SOCIAL_AUTH_REDIRECT_IS_HTTPS`，而該值在 `argv` 含 `test`/`runserver` 時為 False（design 4 節的設計）。測試中以 override 為 True 驗證；正式環境（uwsgi）為 True，沒有問題，但本機用 `runserver` 時 redirect_uri 會是 http。
2. AC-38 的 `sub`：ID token 驗證階段失敗（AC-37）時 log 的 `sub=None`，因為尚未進 pipeline；規格寫「若已取得」，可接受。另外 social-core 自己的 logger 會把完整 traceback 記進 log（含原始例外訊息）。目前測得內容不含 secret/token，但若日後 provider 的例外訊息帶敏感值會被記錄；社群 logger 不在 `tcms.kiwi_auth.sso` 控制範圍內。
3. social-core 7.x 對 `UserSocialAuth` 有 `id_key` 與 extra_data 的 identifier 驗證：沒有 `id_key="sub"` 與 `extra_data` 證據的手建綁定列，登入會以 `AuthAssociationError(identifier_migration_conflict)` 失敗（通用錯誤訊息，非 500）。若管理員曾想在 Admin 以手動新增 `UserSocialAuth` 的方式預先綁定帳號，此作法不可行；請以「預建帳號 + email 對應」（AC-20 變體已測，可行）為準，文件可提示這點。
4. 此環境無 npm 靜態檔、無法連到 quay.io，只跑了 SQLite；MySQL/PostgreSQL 未測。`social_django` 的 migration 與 Kiwi 的 `test_for_missing_migrations` 未在本輪執行。
5. AC-42 已嚴格執行：文件不再有例外，規格/設計文件需由 analyst-designer 遮罩（使用者已選擇 (a)）。
