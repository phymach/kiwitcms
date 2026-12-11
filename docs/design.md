# Kiwi TCMS Angular 前端：設計（階段 1）

> 對應需求：`docs/requirements.md`。範圍：基礎架構、新版面、測試計畫。

## 1. 架構概覽

```mermaid
flowchart LR
  B[瀏覽器] -->|"GET /plan/..."| V["Django view<br/>（權限檢查）"]
  V -->|app_shell.html| B
  B -->|/static/ng/*| N[Nginx 靜態檔]
  B -->|/ui-api/*| U["tcms.ui_api<br/>（新增）"]
  B -->|/json-rpc/| R[既有 JSON-RPC]
  U --> F[既有 Django Form 與 Model]
```

- **殼頁**：計畫頁的 Django view 與網址、權限 decorator 都保留，只把模板換成共用的 `app_shell.html`，由 Angular Router 依網址顯示畫面。因此登入導向與 404 照舊由伺服器處理。
- **兩種 API**：既有 JSON-RPC 負責查詢與單筆操作；新增的 `/ui-api/` 只補 RPC 做不到的部分。
- **與舊頁面並存**：`/plan/` 內用 Angular Router，其他連結一律整頁載入。

### 為何編輯資料不能用 RPC 讀取
`tcms/rpc/handlers.py` 會對回傳字串做 NFKC 正規化、移除隱藏字元並 HTML escape。escape 可還原，正規化不行，用它填編輯表單會在儲存時改掉資料。另外 `TestPlan.create` 會把 `is_active=False` 改回 `True`。所以**表單的讀取與儲存都走 `/ui-api/`**。

## 2. 技術選擇
| 項目 | 選擇 | 說明 |
|---|---|---|
| Angular / Material / CDK | 22.3.x | 2026-12 的穩定版 |
| TypeScript | `>=6.0 <6.1` | Angular 22 的要求 |
| Node.js | `^24.15` | CI 已用 24；Angular 22 最低 24.15 |
| 元件寫法 | standalone、signals、`@if`/`@for`、OnPush、typed reactive forms | 不用 NgModule、NgRx |
| Markdown 編輯器 | `easymde` | SimpleMDE 的維護分支，不需 jQuery |
| Excel / PDF | `write-excel-file` / `pdfmake` | 按下匯出時才 `import()` |
| 圖示 / 字型 | `material-icons` / 系統字型 | 由本機提供，不用 CDN；字型 fallback 含 `Microsoft JhengHei`、`Noto Sans TC` |
| 測試 | Angular CLI 預設（Vitest） | |

版本一律固定（不加 `^`），並提交 `package-lock.json`。

## 3. 檔案異動

```
frontend/                         新增，Angular 專案（不放 tcms/ 下，避免被當靜態檔或 Python 套件）
  src/app/
    app.ts  app.config.ts  app.routes.ts
    core/       bootstrap.service  ui-api.service  rpc.service  i18n.service
                error.interceptor  auth.interceptor  permission.guard
                slash-location.strategy  popup.service  notify.service
    layout/     shell  side-nav  top-bar  message-bar
    shared/     data-table  table-export  markdown-view  markdown-editor
                tags-card  attachments-card  autocomplete  app-link
                confirm-dialog  prompt-dialog  t.pipe
    plans/      plans.routes  plan-search  plan-form  plan-detail
                plan-cases  plan-case-row  plan-tree  plan-clone
                plans.api  plans.models
    errors/     not-found  forbidden
tcms/ui_api/                      新增
  __init__.py  urls.py  base.py  bootstrap.py  plans.py  attachments.py
  assets.py  strings.py  tests/
tcms/core/templatetags/ng_assets.py   新增
tcms/templates/app_shell.html     新增
tcms/urls.py                      加入 ^ui-api/
tcms/testplans/views.py、相關測試  改用殼頁
setup.py                          find_namespace_packages 排除 "frontend*"
Dockerfile、.gitignore、.dockerignore、tests/check-build
.github/workflows/lint.yml、testing.yml
tcms/ 的 eslint 設定              忽略 static/ng
```

`tcms/ui_api` 不需加入 `INSTALLED_APPS`。

## 4. 後端設計

### 4.1 殼頁
`app_shell.html` 不繼承 `base.html`，內容只有：
- `<base href="/">`、viewport、favicon、`<title>`（物件頁為 `TP-<pk>: <name>`，既有測試 `test_get_full_url` 依賴此行為）
- `{% ng_assets %}`、`<app-root></app-root>`
- 沿用 `base.html` 的 Crowdin、Plausible、Scarf 與 `include/ads.html`
- `<noscript>` 提示。不可有 inline script（CSP）

`ng_assets`（實作於 `ui_api/assets.py`）讀取 `TCMS_ROOT_PATH/static/ng/index.html`，取出 `<script type="module" src>` 與 `<link rel="stylesheet|modulepreload">` 輸出，`DEBUG=False` 時快取。檔案不存在時輸出 HTML 註解，讓沒有 Node 的 Python 測試仍可執行。

`testplans/views.py` 的五個 view 保留類別名稱、decorator 與 URL name，改用殼頁，`http_method_names = ["get"]`，移除只供舊模板用的 context。`Clone` 的 `get_clone_objects`、`augment_with_tree_prefix` 移到 `ui_api/plans.py`。

### 4.2 `/ui-api/` 共通規則
`base.py` 的 `JsonView`：

| 情況 | 狀態 | 內容 |
|---|---|---|
| 成功 | 200 | 資料物件 |
| 表單驗證失敗 | 400 | `{"errors": {"欄位": ["訊息"]}}`，非欄位錯誤用 `__all__` |
| 未登入 | 401 | `{"error": "..."}` |
| 無權限（含 CSRF 失敗） | 403 | `{"error": "..."}`（CSRF 失敗為 Django 預設 HTML） |
| 不存在 | 404 | `{"error": "..."}` |

- 回傳原始字串，**不做** HTML escape；`Content-Type: application/json`、`Cache-Control: no-store`。
- 受 CSRF 保護，不得加 `csrf_exempt`。
- 物件權限判斷須與原 view 的 `object_permission_required(..., accept_global_perms=True)` 相同：有全域權限或物件權限即可。

### 4.3 端點

**`GET /ui-api/bootstrap/`**（需登入；會取走並清空 Django messages）
```ts
interface Bootstrap {
  user: { id: number; username: string; hasUsablePassword: boolean };
  permissions: string[];            // user.get_all_permissions()
  csrfToken: string;                // get_token(request)，因 cookie 為 HttpOnly
  language: string;
  version: string;
  defaultPageSize: number;
  serverTime: string; timeZone: string;
  menu: MenuItem[];                 // settings.MENU_ITEMS
  helpMenu: { label: string; url: string }[];
  urls: Record<'logout'|'profile'|'passwordChange'|'resetEmail'|'translationMode', string>;
  messages: { level: string; html: string }[];
}
type MenuItem = { label: string; url?: string; children?: MenuItem[]; separator?: true };
```
`MENU_ITEMS` 中的空 tuple 略過，`("-", "-")` 轉為 separator，第二個元素為 list 時遞迴。

**`GET /ui-api/i18n/`**：`JSONCatalog.as_view(domain="django")`，不需登入。

| 端點 | 權限 | 內容 |
|---|---|---|
| `GET /ui-api/plans/search-options/?product=` | `testplans.view_testplan` | `{products, types, versions}`，皆為 `{id, name}[]`；未給 product 時 versions 為空 |
| `GET /ui-api/plans/<pk>/` | 物件 `view_testplan` | `PlanDetail` |
| `GET /ui-api/plans/form/` | `add_testplan` | `PlanForm`（預設值，product 為第一筆） |
| `POST /ui-api/plans/form/` | `add_testplan` | 建立，回 `{id}` |
| `GET`、`POST /ui-api/plans/<pk>/form/` | 物件 `change_testplan` | 讀取、更新，回 `{id}` |
| `GET /ui-api/plans/<pk>/clone/?p=&tree=` | `add_testplan` | `CloneRow[]` 加 `products`、`versions`（依 product id 分組） |
| `POST /ui-api/attachments/<pk>/delete/` | 同 `attachments.views.delete_attachment` 的規則，不符回 403 | `{}` |

URL 順序：`form/`、`search-options/` 為字面路徑，`<pk>` 限 `\d+`。

```ts
interface PlanDetail {
  id: number; name: string; html: string /* markdown2html */; isActive: boolean;
  createDate: string; extraLink: string | null;
  author: { id: number; username: string };
  product: { id: number; name: string };
  version: string; type: string;
  tree: { id: number; name: string; parentId: number | null; depth: number }[]; // 只有自己時為空陣列
  activeRuns: { id: number; summary: string }[];   // 未結束，最新 5 筆
  attachments: { id: number; filename: string; url: string; owner: { id: number; username: string }; created: string; canDelete: boolean }[];
  caseStatuses: { id: number; name: string; isConfirmed: boolean }[];
  priorities: { id: number; value: string }[];     // 只含 is_active
  menu: MenuItem[];                                 // 原 OBJECT_MENU_ITEMS
}
interface PlanForm {
  values: { name; product; product_version; type; parent: number|null; extra_link; text; is_active };
  parentName: string | null;
  notify: { auto_to_plan_author; auto_to_case_owner; auto_to_case_default_tester; notify_on_plan_update; notify_on_case_update };
  products: Option[]; versions: Option[]; types: Option[];
}
interface CloneRow { id: number; name: string; treePrefix: string; parentId: number|null; cloneName: string; product: number; version: number }
```

**表單儲存**：JSON body 為 `{values, notify}`。沿用 `NewPlanForm` 驗證；`author` 在新增時設為目前使用者、編輯時維持原作者，**不接受前端傳入**。通知設定用 `TestPlanEmailSettings` 的 `modelform_factory` 驗證五個布林欄位，以 `get_or_create(plan=...)` 取得實例後儲存。兩者在同一個 `transaction.atomic()`，新增時 plan 先存。`TestPlan.clean()` 拋出的 `RuntimeError`（樹過深）轉為 `parent` 的欄位錯誤。

> 既有 view 編輯時是先存 formset 再存 plan，通知信收件者依賴最新的通知設定，編輯時請維持這個順序。

## 5. 前端核心

- **啟動**：`provideAppInitializer` 平行載入 bootstrap 與 i18n；bootstrap 回 401 時導向 `/accounts/login/?next=<目前路徑與 query>`。
- **CSRF**：`auth.interceptor` 對 `/ui-api/` 的 POST 加 `X-CSRFToken`。
- **RpcService** `call<T>(method, params)`：POST `/json-rpc/`。非陣列參數包成陣列；回傳後遞迴還原字串的 `&amp; &lt; &gt; &quot; &#x27; &#39;`，**用單次 regex 取代**，避免重複還原。有 `error` 時拋 `RpcError`。
- **RPC 權限錯誤**：未登入與無權限的 RPC 錯誤相同，遇到時重打 bootstrap，401 就導向登入，否則顯示訊息。
- **錯誤**：401 導向登入；403、404 在頁面載入時顯示錯誤頁，操作時顯示 snackbar；其他顯示 snackbar。表單 400 由表單處理。
- **網址斜線**：`SlashLocationStrategy extends PathLocationStrategy`，覆寫 `prepareExternalUrl`，在 path 結尾補 `/`（query 與 hash 之前）。例外是 `/plan/<id>/<slug>`。
- **權限**：`BootstrapService.can(perm)`；`permissionGuard` 用於 search、new、clone，detail、edit 由 API 判斷。
- **app-link**：`/plan/` 開頭走 Router，其餘整頁載入。`href` 一律存在，支援新分頁開啟。
- **彈出視窗相容**（`popup.service`），舊頁面會呼叫 opener 的全域函式：
  - `window.addTestCases(ids, sender)`：計畫明細的進階搜尋，開 `/cases/search/?allow_select=1&nonav=1`（實際路徑以 `testcases-search` 為準）。
  - `window.dismissAddRelatedObjectPopup(win, newId, newRepr)`：新增 Product、Version，開 `/admin/management/{product,version}/add/?_popup=1`。視窗命名與 grappelli 回呼行為請對照 `RelatedObjectLookups.js`。
  - 離開頁面時移除。
- **i18n**：`t` pipe 與 `I18nService.t(msgid)`，找不到時回 msgid；複數值取第一個。優先用既有 msgid；新字串列在 `tcms/ui_api/strings.py`（`gettext_noop`），並補進 `en` 與 `zh_Hant` 的 `django.po`。
- **HTML**：只有 `markdown-view` 與 `message-bar` 可用 `[innerHTML]`，且一律經 Angular 內建 sanitizer。禁用 `bypassSecurityTrust*`。編輯器預覽以 `DomSanitizer.sanitize(SecurityContext.HTML, ...)` 處理。

## 6. 版面設計
- Material 3，`mat.theme`：主色 `$green-palette`、輔色 `$cyan-palette`、`density: -2`、淺色。
- **頂列**：選單按鈕、Logo（連 `/`）、頁面標題；右側為伺服器時間、語言、說明、使用者選單（項目同 `navbar.html`）。登出為 POST `/accounts/logout/` 表單，附 `csrfmiddlewaretoken`。
- **左側選單**：240px，寬度不足 960px 時改為覆蓋式。依 `menu` 遞迴展開，標示目前頁。
- **內容**：最大寬 1600px，間距 24px，卡片式。`?nonav` 時只顯示內容。
- 列印時隱藏導覽、工具列與按鈕。

| 頁面 | 版面 |
|---|---|
| 搜尋 | 上方可收合的條件卡；下方結果表，工具列為複製、匯出、欄位顯示 |
| 明細 | 標題列（停用者加「Inactive」標籤）右側為編輯按鈕與更多選單；左 2/3 為內容與案例清單，右 1/3 為資訊、計畫樹、進行中執行、標籤、附件 |
| 新增、編輯 | 分「基本資料」「內容」「通知」三張卡，底部固定儲存列 |
| 複製 | 每個計畫一列；狀態以圖示表示，錯誤顯示在該列下方 |

## 7. 測試計畫頁細節
行為以舊碼為準，開發時對照：`testplans/static/testplans/js/*.js`、`testplans/templates/testplans/*.html`、`static/js/{utils,tags,datatables_common}.js`。以下只列需要決定或容易遺漏的地方。

### 搜尋
- RPC `TestPlan.filter` 的參數名稱照 `search.js`，日期用 `<input type="date">`，送出 `YYYY-MM-DD 23:59:59` 與 `00:00:00`。
- 載入即自動查詢。網址參數：`name`、`product`、`product_version`、`type`、`author`、`default_tester`、`tag`。搜尋後把條件寫回網址（`replaceUrl`）。
- 標籤另以 `Tag.filter {plan__in}` 取得並去重，沒有結果時不呼叫。
- 父計畫也在結果中的子計畫預設收合在父列下，不占頁面筆數（改善舊版隱藏列打亂分頁的問題）。`children__count` 大於結果中的子計畫數時顯示提示圖示。排序只套用在頂層，子列跟隨父列。匯出包含全部結果。
- 多筆複製：`/plan/<第一筆>/clone/?p=<其餘>`。

### 新增、編輯
- 換 product 時以 `Version.filter {product}` 重載 version 並選第一筆。
- Parent：自動完成用 `TestPlan.filter`（接受 `TP-12`、`12`、3 字以上名稱），可清除。
- Markdown 編輯器：工具列同 `simplemde_security_override.js`，上傳用 `User.add_attachment`；自動儲存 key 用路徑，儲存成功後清除；`spellChecker: false`、`autoDownloadFontAwesome: false`（加入 `font-awesome@4.7.0` 供圖示使用）。
- 儲存成功導向 `/plan/<id>/`。有未儲存變更時離開須確認。

### 明細案例清單
- 載入：`TestCase.sortkeys {plan}` 與 `TestCase.filter {plan}`；已確認狀態取自 `caseStatuses`。
- 篩選、排序欄位照 `toolbar_dropdown.html`，另加 Component、Tag（走 RPC）。輸入 300ms debounce，只採用最後一次結果。
- 全選只影響目前可見的列；批次操作只套用在「已選且可見」。
- 排序模式：進入時清除篩選並隱藏勾選框，用 CDK drag-drop；按完成時若順序改變，**依序** `await` 各列 `TestPlan.update_case_order(plan, case, index*10)`，失敗則提示並重新載入；取消則還原。
- `TestCase.update` 的回傳不含 sortkey，合併時保留原值。欄位是否完整請確認，不足就重查該案例。
- 批次用 `Promise.allSettled`，完成後彙總失敗數。
- 預設測試者、審查者用 `prompt-dialog`，移除用 `confirm-dialog`，不用 `window.prompt/confirm/alert`。
- 加入案例後不整頁重新整理，改重載清單；已存在者略過。
- 展開時才載入 Markdown、附件、元件、標籤、留言。留言表單與刪除只在「案例未確認且有權限」時顯示（照舊）。
- 複製案例 `/cases/clone/?c=`；新執行 `/runs/from-plan/<id>/?c=`，含未確認案例時阻擋；新案例 `/case/new/?from_plan=<id>`（實際路徑以 Django URL 為準）。

### 標籤與附件
- 標籤：`Tag.filter {plan}` 依 id 去重；`TestPlan.add_tag`、`remove_tag`；權限 `testcases.add_testcasetag` 顯示新增（照舊模板）、`testplans.delete_testplantag` 顯示刪除。實際新增由 RPC 檢查，失敗顯示錯誤。
- 附件上傳：`TestPlan.add_attachment(id, filename, base64)`，完成後重載。刪除走 `/ui-api/`。

### 複製
- 每列 `TestPlan.clone(id, {name, product, version, copy_testcases, parent?})`。
- 狀態放在元件內的 `Map<來源 id, 新 id>`，**重試時保留**已成功者（舊版會遺失，導致導頁與父子關係錯誤）。
- 全部成功後：tree 模式逐列 `TestPlan.update(newId, {parent})`，子列的 parent 為其父的新 id，根列為來源的 parent（沒有就略過）；再導向根列的新計畫。非 tree 模式單筆導向新計畫，多筆導向 `/plan/search/`。

## 8. 建置
- `angular.json`：application builder；`outputPath: {base: "../tcms/static/ng", browser: ""}`、`deployUrl: "/static/ng/"`、`outputHashing: "all"`、`optimization.styles.inlineCritical: false`（否則 inline `onload` 違反 CSP）、`budgets` initial 錯誤上限 1MB。
- 開發：`npm start` 用 `proxy.conf.json` 把 `/ui-api`、`/json-rpc`、`/accounts`、`/static`、`/uploads` 等轉給 Django。
- npm scripts：`start`、`build`、`lint`（angular-eslint）、`test`（單次執行）。
- Dockerfile：webpack 之後執行 `cd frontend && npm ci && npm run build && rm -rf node_modules`。先確認 CentOS 的 `nodejs24` 版本 ≥ 24.15，不足則改用獨立 `node:24` 階段建置後 COPY。
- `tests/check-build`：加檢查 tarball 含 `tcms/static/ng/index.html`。**不要在本機執行此腳本，它會刪除 `.venv` 與 `node_modules`。**
- CI：`lint.yml` 加 Angular lint 與 unit test；建置 bundle.js 的 job 加建 Angular。
- `.gitignore`：`tcms/static/ng/`、`frontend/node_modules/`、`frontend/.angular/`。`.dockerignore` 加後兩者。

## 9. 取捨
| 決定 | 替代方案 | 理由 |
|---|---|---|
| Django 殼頁 | 獨立前端伺服器 | 沿用 session、權限與單一映像檔，分階段替換最簡單 |
| 保留 JSON-RPC 加少量 `/ui-api/` | 全面改 REST | 避免重寫約 130 個方法 |
| 沿用 `.po` 翻譯 | Angular 內建 i18n | 內建方式需每種語言各建置一份 |
| Angular sanitizer | 信任後端 bleach | 多一層防護；代價是 Markdown 的 inline `style` 會被移除 |

## 10. FR 對應
| FR | 設計 |
|---|---|
| FR-1、FR-17 | §2、§8 |
| FR-2 | §4.1、§5 SlashLocationStrategy |
| FR-3、FR-5 | §4.2、§5 |
| FR-4 | §4.3 bootstrap、§6 |
| FR-6 | §5 i18n |
| FR-8 | §4.3、§7 |
| FR-13 | §3 `shared/` |
| FR-16 | §4.2、§4.3 |
| FR-18 | `base.html` 與其資源不動 |
| FR-19 | §11 步驟 6 |

## 11. 實作順序
1. Angular 專案、建置設定、殼頁、`ng_assets`
2. bootstrap、i18n、RPC、版面
3. 搜尋頁與共用表格
4. 新增、編輯頁與 Markdown 編輯器
5. 明細頁、複製頁；Docker 與 CI
6. **測試全數通過後**移除 `testplans/templates/testplans/`、`testplans/static/testplans/js/` 與 `index.js` 中的對應項目。移除前以 Grep 確認無其他引用（例如 `datatables_override.css`、`tree_view_html`、`tests/check-build` 對 `tcms/testplans/{static,templates}` 的檢查）
