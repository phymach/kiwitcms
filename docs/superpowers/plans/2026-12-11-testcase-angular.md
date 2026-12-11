# 階段 2：測試案例頁改為 Angular Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `/case/<id>/`、`/case/<id>/edit/`、`/cases/new/`、`/cases/search/`、`/cases/clone/` 五個頁面從 Django 模板 + jQuery 換成 `frontend/` 的 Angular 元件，功能與現況對等（FR-9）。

**Architecture:** 與階段 1 相同：Django view 保留網址與權限檢查，只回傳 `app_shell.html`；表單讀寫、明細彙整與複製走新增的 `/ui-api/cases/...`，查詢與單筆操作走既有 JSON-RPC。前端新增延遲載入的 `cases/` 模組，並把測試執行頁之後也會用到的卡片（屬性、缺陷、時間長度）做成 `shared/` 元件。

**Tech Stack:** Django（既有 Form 與 Model）、Angular 22.3 standalone + signals + typed reactive forms、Angular Material、Vitest。

**Spec:** `docs/requirements.md`（FR-9 與全部 NFR）、`docs/design.md`（§4.2 `/ui-api/` 共通規則、§5 前端核心、§6 版面）。行為以舊碼為準，開發時對照：
`tcms/testcases/views.py`、`tcms/testcases/forms.py`、`tcms/testcases/templates/testcases/*.html`、`tcms/testcases/static/testcases/js/*.js`、`tcms/static/js/{properties,bugs,utils}.js`、`tcms/templates/include/{tc_executions,properties_card,bugs_table}.html`。

## Global Constraints

- 開工前從 `feature/angular-frontend` 開分支（`master` 尚無 Angular 程式碼） `angular-testcases`，所有 commit 都在該分支。
- 既有 JSON-RPC、XML-RPC 的參數、回傳與權限不得改變（FR-16）；`tcms/rpc/` 底下的測試不得修改。
- 網址、URL name、view 類別名稱與權限 decorator 全部保留（FR-2、FR-3）。
- `base.html`、PatternFly、`bundle.js` 及其資源不動（FR-18）。
- `/ui-api/` 一律繼承 `tcms.ui_api.base.JsonView`：回傳原始字串不 escape、400 為 `{"errors": {欄位: [訊息]}}`、不得 `csrf_exempt`；物件權限用 `require_permission(user, perm, obj)`。
- 前端不用 jQuery、不用 `window.prompt/confirm/alert`、禁用 `bypassSecurityTrust*`；`[innerHTML]` 只能出現在 `markdown-view` 與 `message-bar`。
- 元件寫法照 `frontend/src/app/plans/`：standalone、`ChangeDetectionStrategy.OnPush`、signals、`@if`/`@for`、`inject()`。
- npm 套件版本固定、不加 `^`；本階段不新增 npm 套件。
- 文字優先使用 `tcms/locale/` 已有的 msgid（舊模板裡的 `{% trans %}` 字串）；新 msgid 要加到 `tcms/ui_api/strings.py` 以及 `en`、`zh_TW` 的 `django.po`。
- 初始 JavaScript 不超過 1 MB（`angular.json` 的 budget 會擋）。
- **不要在本機執行 `tests/check-build`**，它會刪除 `.venv` 與 `node_modules`。
- 驗證指令：
  - 後端：`python manage.py test <模組> --settings=tcms.settings.test -v2`
  - 前端（在 `frontend/` 下）：`npm test`、`npm run lint`、`npm run build`

## 階段 2 驗收標準

`docs/requirements.md` 寫明各階段開始時補上驗收標準；以下為本階段的提案，Task 9 會把它寫回該文件。

| 編號 | 條件 |
|---|---|
| AC2-1 | 五個網址直接開啟、重新整理、上一頁下一頁皆正確，站內切換保留結尾斜線；頁面不載入 jQuery |
| AC2-2 | 搜尋：每個條件正確、網址參數會帶入並在搜尋後寫回、匯出與欄位顯示可用 |
| AC2-3 | `/cases/search/?allow_select=1&nonav=1` 從 Angular 計畫頁與舊測試執行頁開啟時，都能勾選並把案例傳回開啟者 |
| AC2-4 | 新增、編輯：全部欄位、兩個時間長度、七個通知開關與 CC 清單可儲存並讀回；錯誤顯示在欄位旁；`?from_plan=` 會把新案例加入該計畫；就地新增的 Product、Category、Template 可選用 |
| AC2-5 | 明細：基本資訊、Markdown、備註、執行紀錄（依計畫分組，含缺陷與留言）、缺陷、所屬計畫、標籤、元件、屬性、附件皆可檢視，有權限者可增刪 |
| AC2-6 | 複製：單筆導向新案例編輯頁；多筆單一計畫導向該計畫；其餘導向計畫搜尋並顯示成功訊息 |
| AC2-7 | 只有檢視權限者看不到任何新增、刪除、編輯入口；直接呼叫新 API 得 403；只有物件層級權限者可開啟該案例 |
| AC2-8 | 摘要與備註含 `<b>&"'` 時原樣顯示，編輯儲存後不變；含 `<script>` 的 Markdown 不會執行 |
| AC2-9 | 既有 RPC 測試不需修改即通過；Angular build、lint、單元測試無錯誤 |
| AC2-10 | 測試案例與測試計畫的舊模板、舊 JS 已移除，webpack 仍可建置，其他舊頁面正常 |

## Review Focus

1. **彈出視窗的開啟者不是 Angular 或已關閉**：舊測試執行頁開啟選取視窗，或開啟者已關閉時按「Select」，應把 ID 傳給 `window.opener.addTestCases`，沒有開啟者時顯示錯誤而不是丟例外。→ Task 3 `sendToOpener` 測試。
2. **特殊字元往返**：摘要 `<b>&"'` 經編輯頁讀取再儲存後資料庫內容不變。→ Task 2 `test_special_characters_roundtrip`。
3. **空資料庫**：沒有任何 Product、或 Product 沒有 Category 時開新增頁，應回 200 且對應欄位為 `null`，儲存時顯示必填錯誤。→ Task 2 `test_defaults_without_products`。
4. **複製參數不合法**：`?c=abc`、不存在的 ID、空清單，應被忽略或回欄位錯誤，不得 500。→ Task 2 `test_clone_ignores_invalid_ids`、`test_clone_requires_a_case`。
5. **預設測試者不存在或重複 email**：輸入不存在的使用者應得到 `default_tester` 欄位錯誤；編輯頁讀回的是 username（唯一），不是 email。→ Task 2 `test_unknown_default_tester`、`test_edit_returns_username`。

## File Structure

```
tcms/ui_api/
  base.py            修改：加入 to_pk、options（從 plans.py 搬來）
  attachments.py     修改：加入 serialize_attachments(user, obj)
  plans.py           修改：改用上面兩處
  cases.py           新增：全部 /ui-api/cases/ 端點
  urls.py            修改
  menu.py            修改：LINK_PERMISSIONS 加 testcases-search
  strings.py         修改
  tests/test_cases.py、tests/test_case_form.py   新增
tcms/testcases/views.py              修改：五個 view 改為殼頁
tcms/testcases/tests/test_views.py   修改
frontend/src/app/
  app.routes.ts                 修改：加 case、cases
  core/unsaved.guard.ts         從 plans/ 搬來
  core/popup.service.ts         修改：加 addCategoryUrl、addTemplateUrl、sendToOpener
  shared/app-link.ts            修改：isInternal 加 /case/、/cases/
  shared/data-table.ts、.html   修改：加 selectable 輸入
  shared/duration.ts            新增：純函式 + DurationInput 元件
  shared/properties-card.ts     新增
  shared/bugs-card.ts           新增
  cases/cases.routes.ts  cases.models.ts  cases.api.ts
  cases/case-search-query.ts  case-search.ts  case-search.html
  cases/case-detail.ts  case-detail.html  case-detail.scss
  cases/case-executions.ts  case-components.ts  case-plans.ts
  cases/case-form.ts  case-form.html
  cases/case-clone.ts
  cases/cases.spec.ts           新增；shared 的新測試加到既有 shared/shared.spec.ts
```

---

### Task 1: 清除階段 1 留下的測試計畫舊碼

階段 1 的 AC-19 尚未完成：計畫頁的 view 已不使用舊模板，但檔案仍在，`index.js` 也還在匯入。

**Files:**
- Delete: `tcms/testplans/templates/testplans/`（`get.html`、`search.html`、`mutable.html`、`clone.html`、`toolbar_dropdown.html`）
- Delete: `tcms/testplans/static/testplans/js/`（`get.js`、`search.js`、`mutable.js`、`clone.js`）
- Modify: `tcms/static/js/index.js`（移除四個 `pageTestplans*` 的 import 與 `pageHandlers` 項目）

**Interfaces:** 無。

- [ ] **Step 1: 確認沒有其他引用**

Run: `git grep -n "testplans/js\|testplans/get.html\|testplans/search.html\|testplans/mutable.html\|testplans/clone.html\|toolbar_dropdown\|page-testplans" -- . ":!tcms/locale" ":!docs"`
Expected: 只列出即將刪除的檔案與 `tcms/static/js/index.js`。若 `tests/check-build`、`MANIFEST.in` 或其他模板出現，先把該引用一併移除；若 `tcms/testruns` 或 `tcms/testcases` 的檔案出現，**停下來回報**，不要刪。

- [ ] **Step 2: 刪除檔案並修改 `index.js`**

- [ ] **Step 3: 確認 webpack 仍可建置、lint 通過**

Run（在 `tcms/` 下）: `./node_modules/.bin/webpack && ./node_modules/.bin/eslint static/js`
Expected: 兩者皆無錯誤。`utils.js` 中因此變成沒人用的 export 先不動（Task 9 統一清）。

- [ ] **Step 4: 後端測試**

Run: `python manage.py test tcms.testplans tcms.ui_api --settings=tcms.settings.test -v2`
Expected: 全數通過。

- [ ] **Step 5: Commit** — `Remove the TestPlan templates and JavaScript replaced by Angular`

---

### Task 2: `/ui-api/cases/` 後端端點

**Files:**
- Modify: `tcms/ui_api/base.py`、`tcms/ui_api/attachments.py`、`tcms/ui_api/plans.py`、`tcms/ui_api/urls.py`
- Create: `tcms/ui_api/cases.py`
- Test: `tcms/ui_api/tests/test_cases.py`、`tcms/ui_api/tests/test_case_form.py`

**Interfaces:**
- Consumes: `JsonView`、`has_permission`、`require_permission`（`ui_api/base.py`）；`can_delete`（`ui_api/attachments.py`）；`to_local_iso`（`ui_api/bootstrap.py`）；`serialize_menu`（`ui_api/menu.py`）；`TestCaseForm`、`CaseNotifyForm`、`CloneCaseForm`（`tcms/testcases/forms.py`）；`get_comments`（`tcms/core/helpers/comments.py`）；`markdown2html`。
- Produces（後續前端 task 依賴的 JSON 形狀，鍵名即為下列 TypeScript 介面，定義在 Task 3 的 `cases.models.ts`）：

| 端點 | URL name | 權限 | 回傳 |
|---|---|---|---|
| `GET cases/search-options/?product=` | `ui-cases-search-options` | `testcases.view_testcase` | `CaseSearchOptions` |
| `GET cases/<pk>/` | `ui-cases-get` | 物件 `testcases.view_testcase` | `CaseDetailData` |
| `GET cases/form/?from_plan=` | `ui-cases-new` | `testcases.add_testcase` | `CaseFormData` |
| `POST cases/form/` | 同上 | `testcases.add_testcase` | `{id}` |
| `GET`、`POST cases/<pk>/form/` | `ui-cases-edit` | 物件 `testcases.change_testcase` | `CaseFormData`、`{id}` |
| `GET cases/clone/?c=` | `ui-cases-clone` | `testcases.add_testcase` | `CaseCloneData` |
| `POST cases/clone/` | 同上 | `testcases.add_testcase` | `{url, message}` |

URL 順序：`search-options/`、`form/`、`clone/` 字面路徑在前，`<pk>` 限 `\d+`。

需要決定的細節：

- **共用搬移**：`to_pk`、`options`、`MAX_PK` 從 `plans.py` 搬到 `base.py`；`PlanDetailView.attachments` 的內容搬成 `attachments.py` 的 `serialize_attachments(user, obj) -> list[dict]`，`plans.py` 改呼叫它。既有 plans 測試不得修改。
- **search-options**：`products`、`statuses`（`TestCaseStatus`）為 `{id, name}`；`priorities` 只含 `is_active`，`name` 取 `value`。給了 `product` 才回 `categories`、`components`（`{id, name}`）與 `plans`（`{id, name, parent}`，該 product 的全部計畫，依 `pk` 排序），否則三者為空陣列。
- **detail**：時間長度一律回**秒數整數**，`setupDuration`、`testingDuration` 為 `None` 時回 `null`，`expectedDuration` 一律是數字。`executions` 照舊 view 的 queryset（`select_related("run", "run__plan", "tested_by", "status").order_by("run__plan", "run")`），依計畫分組；每筆含 `bugs`（`execution.get_bugs()` 的 url）與 `comments`（`get_comments(execution)` 的 `comment`、`submit_date`）。`menu` 規則照 `PlanDetailView.menu`：Edit 看物件 `change_testcase`；Clone 看全域 `add_testcase`，網址為 `reverse("testcases-clone") + "?c=<pk>"`；History 一律有；Object permissions 看全域 `change_testcase`；Delete 看物件 `delete_testcase`。
- **form 預設值（新增）**：`product` 為 `from_plan` 的 product，否則第一筆 Product；`category` 為該 product 依 `pk` 第一筆；`case_status` 為依 `pk` 第一筆；`priority` 為 `is_active` 中依 `pk` 第一筆；沒有資料時皆為 `null`。字串欄位為 `""`、`is_automated` 為 `False`、時間長度為 `null`；`notify` 七個布林為 `True`、`cc_list` 為 `""`。`templates` 回全部 `Template`（`{id, name, text}`）；`fromPlan` 為 `{id, name}` 或 `null`，`from_plan` 不存在時回 404。
- **form 值（編輯）**：`default_tester` 回 **username**（舊 view 回 email，但 email 不保證唯一，`UserField` 兩者都接受）。`script`、`arguments`、`requirement`、`notes`、`extra_link` 的 `None` 轉 `""`。`templates` 為空陣列、`fromPlan` 為 `null`。
- **form 儲存**：body 為 `{values, notify, fromPlan}`。`values` 只取 `CASE_FIELDS`（下列 15 個），`author` 由伺服器決定（新增為目前使用者、編輯維持原作者）。用 `TestCaseForm(data, instance=case, request=request)` 並 `populate(product_id=to_pk(data["product"]))`。時間長度以秒數整數傳入（`DurationField` 接受）。通知用 `CaseNotifyForm`（含 `cc_list` 的 email 驗證），以 `TestCaseEmailSettings.objects.get_or_create(case=...)` 取得實例。全部在同一個 `transaction.atomic()`：新增時先存 case、`fromPlan` 有值就 `plan.add_case(case)`、再存通知，**交易成功後**送 `NEW_TEST_CASE_SIGNAL`；編輯時先存通知再存 case（通知信依賴最新設定）。兩個 form 的錯誤合併成一個 `errors` 物件。

```python
CASE_FIELDS = (
    "summary", "default_tester", "product", "category", "case_status", "priority",
    "is_automated", "setup_duration", "testing_duration", "text",
    "script", "arguments", "requirement", "extra_link", "notes",
)
NOTIFY_FIELDS = (
    "notify_on_case_update", "notify_on_case_delete", "auto_to_case_author",
    "auto_to_case_tester", "auto_to_run_manager", "auto_to_run_tester",
    "auto_to_execution_assignee",
)  # 另有字串欄位 cc_list
```

- **clone GET**：`c` 可重複，逐一 `to_pk`；`cases` 為存在者的 `{id, summary}`（依 `pk`），`plans` 為這些案例所屬計畫的聯集 `{id, name}`。沒有任何有效案例時兩者皆為空陣列（200）。
- **clone POST**：body `{case: number[], plan: number[]}`，用 `CloneCaseForm` + `populate(case_ids)` 驗證，`case` 為空時回 `errors: {"case": [_("At least one TestCase is required")]}`。在 `transaction.atomic()` 內對每個案例呼叫 `tc.clone(request.user, plans)`。回傳照舊 view 的三種導向：一個案例 → `reverse("testcases-edit", args=[new.pk])`；否則一個計畫 → `reverse("test_plan_url", args=[plan.pk])`；否則 `reverse("plans-search")`，`message` 為 `_("TestCase cloning was successful")`。前兩種的 `message` 為 `""`。

- [ ] **Step 1: 寫失敗的測試**

測試類別繼承 `tcms.tests.LoggedInTestCase`，寫法照 `tcms/ui_api/tests/test_plans.py` 與 `test_plan_form.py`（`user_should_have_perm`、`assign_perm`、`json.dumps` + `content_type="application/json"`）。必須包含下列測試，名稱與關鍵斷言如下：

`test_cases.py`
```python
def test_search_options_without_product(self):      # categories == components == plans == []
def test_search_options_for_product(self):          # plans 含 {"id", "name", "parent"}；不含其他 product 的資料
def test_search_options_requires_permission(self):  # 403
def test_detail(self):                              # 鍵集合等於 CaseDetailData；setupDuration == 3600；expectedDuration == 3660
def test_detail_durations_are_null(self):           # setupDuration is None，expectedDuration == 0
def test_detail_groups_executions_by_plan(self):    # 兩個計畫各一筆執行 → len(executions) == 2，含 bugs 與 comments
def test_detail_with_object_permission_only(self):  # assign_perm 後 200，沒有則 403
def test_detail_menu_for_viewer(self):              # 只有 History
def test_detail_not_found(self):                    # 404，pk 超過 MAX_PK 也是 404
def test_strings_are_not_escaped_but_markdown_is_sanitized(self):  # summary '<b>&"\'' 原樣；html 不含 <script
def test_clone_data(self):                          # ?c=<a>&c=<b> → 兩個 cases 與其計畫聯集
def test_clone_ignores_invalid_ids(self):           # ?c=abc&c=999999999&c=<a> → 只有 a，狀態 200
def test_clone_one_case(self):                      # url == reverse("testcases-edit", args=[new_pk])；新案例作者為目前使用者、狀態為未確認
def test_clone_many_cases_one_plan(self):           # url == reverse("test_plan_url", args=[plan.pk])
def test_clone_many_cases_many_plans(self):         # url == reverse("plans-search")，message 非空
def test_clone_requires_a_case(self):               # {"case": []} → 400，errors 有 "case"
def test_clone_requires_permission(self):           # GET 與 POST 皆 403
```

`test_case_form.py`
```python
def test_defaults(self):                    # product 為第一筆；notify 七個 True；cc_list == ""；templates 有內容
def test_defaults_from_plan(self):          # ?from_plan=<pk> → product 為該計畫的 product，fromPlan == {"id", "name"}
def test_defaults_unknown_plan(self):       # 404
def test_defaults_without_products(self):   # 刪光 Product → 200，product 與 category 為 None
def test_create(self):                      # 200 回 {id}；author 為目前使用者；NEW_TEST_CASE_SIGNAL 送出一次（patch send）
def test_create_ignores_author_from_browser(self):  # values 帶 "author": 別人 → 仍為目前使用者
def test_create_from_plan(self):            # fromPlan → 案例已在該計畫內
def test_create_stores_durations(self):     # setup_duration 3600 → timedelta(hours=1)；None → None
def test_create_stores_notify(self):        # 七個 False 與 cc_list "a@example.com, b@example.com" 讀回相同
def test_invalid_cc_list(self):             # 400，errors 有 "cc_list"，資料庫沒有新增案例
def test_required_fields(self):             # summary "" → 400，errors 有 "summary"
def test_unknown_default_tester(self):      # 400，errors 有 "default_tester"
def test_category_of_another_product(self): # 400，errors 有 "category"
def test_create_requires_permission(self):  # 403
def test_edit_returns_username(self):       # values["default_tester"] == tester.username
def test_edit(self):                        # 更新後 author 不變
def test_edit_saves_notify_before_case(self):   # 照 test_plan_form.py 的同名測試寫法
def test_edit_with_object_permission_only(self):
def test_edit_requires_permission(self):    # GET 與 POST 皆 403
def test_special_characters_roundtrip(self):    # summary、notes 為 '<b>&"\'' ：GET 取回後原封 POST，資料庫內容逐字相同
def test_malformed_body(self):              # 非 JSON、非 dict → 400，errors 有 "__all__"
```

- [ ] **Step 2: 執行確認失敗**

Run: `python manage.py test tcms.ui_api.tests.test_cases tcms.ui_api.tests.test_case_form --settings=tcms.settings.test -v2`
Expected: FAIL，`NoReverseMatch: 'ui-cases-...'`。

- [ ] **Step 3: 做共用搬移**（`base.py`、`attachments.py`、`plans.py`），跑 `tcms.ui_api` 既有測試確認仍通過。

- [ ] **Step 4: 實作 `cases.py` 與 `urls.py`**

類別：`SearchOptionsView`、`CaseDetailView`、`CaseFormView`（基底，含 `form_response`、`save`）、`NewCaseFormView`、`EditCaseFormView`、`CloneCaseView`；模組函式 `get_case(pk)`。結構對照 `plans.py`。

- [ ] **Step 5: 執行確認通過**

Run: `python manage.py test tcms.ui_api --settings=tcms.settings.test -v2`
Expected: 全數 PASS。

- [ ] **Step 6: Lint** — Run: `flake8 tcms/ui_api && pylint --load-plugins=kiwi_lint tcms/ui_api`（指令以 `Makefile` 與 `.github/workflows/lint.yml` 為準）。Expected: 無錯誤。

- [ ] **Step 7: Commit** — `Add /ui-api/ for TestCase pages`

---

### Task 3: 前端骨架與搜尋頁

**Files:**
- Modify: `frontend/src/app/app.routes.ts`、`shared/app-link.ts`、`shared/data-table.ts`、`shared/data-table.html`、`core/popup.service.ts`
- Move: `plans/unsaved.guard.ts` → `core/unsaved.guard.ts`（更新 `plans/` 內的 import）
- Create: `cases/cases.routes.ts`、`cases/cases.models.ts`、`cases/cases.api.ts`、`cases/case-search-query.ts`、`cases/case-search.ts`、`cases/case-search.html`
- Test: `cases/cases.spec.ts`、`shared/shared.spec.ts`

**Interfaces:**
- Consumes: Task 2 的端點；`UiApiService.get/post`、`RpcService.call`、`BootstrapService.can`、`DataTable`、`Column<T>`、`formatDate`、`splitByComma`（`plans/search-query.ts`）。
- Produces:

```ts
// cases/cases.routes.ts
export const caseRoutes: Routes    // 掛在 'case'：':id'、':id/edit'
export const casesRoutes: Routes   // 掛在 'cases'：'search'、'new'、'clone'

// core/popup.service.ts
export function addCategoryUrl(product: number): string   // /admin/testcases/category/add/?_popup=1&product=<id>
export function addTemplateUrl(): string                  // /admin/testcases/template/add/?_popup=1
/** false 表示沒有可用的開啟者 */
export function sendToOpener(ids: number[], win?: Window): boolean

// shared/data-table.ts
readonly selectable = input(true)   // false 時不顯示勾選欄

// cases/cases.models.ts（全部 task 共用，本 task 一次定義完）
export interface PlanOption { id: number, name: string, parent: number | null }
export interface CaseSearchOptions {
  products: Option[], priorities: Option[], statuses: Option[]
  categories: Option[], components: Option[], plans: PlanOption[]
}
/** TestCase.filter */
export interface CaseSearchRecord {
  id: number, summary: string, create_date: string, is_automated: boolean
  category__name: string, priority__value: string, case_status__name: string
  author__username: string, default_tester__username: string | null
}
export interface ExecutionData {
  id: number, runId: number, runSummary: string
  status: { name: string, icon: string, color: string }
  testedBy: string | null, stopDate: string | null
  bugs: string[], comments: { text: string, date: string }[]
}
export interface CaseDetailData {
  id: number, summary: string, html: string, notes: string
  author: { id: number, username: string }
  defaultTester: { id: number, username: string } | null
  product: Option, category: string
  status: { name: string, isConfirmed: boolean }, priority: string
  createDate: string
  setupDuration: number | null, testingDuration: number | null, expectedDuration: number
  isAutomated: boolean, script: string, arguments: string, requirement: string
  extraLink: string | null
  executions: { plan: Option, executions: ExecutionData[] }[]
  attachments: Attachment[], menu: MenuItem[]
}
export interface CaseValues {
  summary: string, default_tester: string
  product: number | null, category: number | null, case_status: number | null, priority: number | null
  is_automated: boolean, setup_duration: number | null, testing_duration: number | null
  text: string, script: string, arguments: string, requirement: string, extra_link: string, notes: string
}
export interface CaseNotifyValues {
  notify_on_case_update: boolean, notify_on_case_delete: boolean, auto_to_case_author: boolean
  auto_to_case_tester: boolean, auto_to_run_manager: boolean, auto_to_run_tester: boolean
  auto_to_execution_assignee: boolean, cc_list: string
}
export interface CaseFormData {
  values: CaseValues, notify: CaseNotifyValues
  products: Option[], categories: Option[], statuses: Option[], priorities: Option[]
  templates: { id: number, name: string, text: string }[]
  fromPlan: Option | null
}
export interface CaseCloneData { cases: { id: number, summary: string }[], plans: Option[] }

// cases/cases.api.ts
@Injectable({ providedIn: 'root' }) export class CasesApi {
  searchOptions(product: string): Promise<CaseSearchOptions>
  case(id: number): Promise<CaseDetailData>
  form(id: number | null, fromPlan: string | null): Promise<CaseFormData>
  save(id: number | null, values: CaseValues, notify: CaseNotifyValues, fromPlan: number | null): Promise<{ id: number }>
  cloneData(c: string[]): Promise<CaseCloneData>
  clone(cases: number[], plans: number[]): Promise<{ url: string, message: string }>
  categories(product: number): Promise<Option[]>      // RPC Category.filter {product}
}

// cases/case-search-query.ts
export interface CaseSearchForm {
  summary: string, before: string, after: string, is_automated: '' | 'true' | 'false'
  product: string, include_product: boolean, category: string, component: string
  plan: string[], include_child_tps: boolean, priority: string[], case_status: string[]
  author: string, default_tester: string, text: string, tag: string, run: string
}
export function formFromUrl(params: Pick<ParamMap, 'get' | 'getAll'>): CaseSearchForm
export function formToUrl(form: CaseSearchForm): Record<string, string | string[] | null>
export function withChildPlans(selected: number[], plans: PlanOption[]): number[]
export function formToRpc(form: CaseSearchForm, plans: PlanOption[]): Record<string, unknown>
```

需要決定的細節：

- 路由守衛：`search` 用 `permissionGuard('testcases.view_testcase')`；`new` 用 `add_testcase` + `unsavedGuard`；`clone` 用 `add_testcase`；`:id/edit` 用 `unsavedGuard`；`:id` 不設守衛（由 API 判斷）。本 task 先只接上 `search`，其餘路由在各自的 task 加入。
- `isInternal(url)`：`/plan/`、`/case/`、`/cases/` 開頭為站內。
- `formToRpc` 的對應（照 `testcases/js/search.js`）：

| 表單欄位 | RPC 參數 |
|---|---|
| `summary` | `summary__icontains` |
| `before` / `after` | `create_date__lte: '<日期> 23:59:59'` / `create_date__gte: '<日期> 00:00:00'` |
| `product`（且 `include_product` 為 true） | `category__product` |
| `category` / `component` | `category` / `component` |
| `priority` / `case_status`（非空） | `priority__in` / `case_status__in` |
| `author` / `default_tester` | `author__username__startswith` / `default_tester__username__startswith` |
| `run` | `executions__run__in: [run]` |
| `plan`（非空） | `plan__in`；`include_child_tps` 為 true 時用 `withChildPlans` 加入全部後代 |
| `is_automated` 為 `'true'` / `'false'` | `is_automated: true` / `false`；`''` 不送 |
| `text` | `text__icontains` |
| `tag` | `tag__name__in: splitByComma(tag)` |

- 網址參數：`include_product` 預設 true，只有 false 時寫成 `include_product=0`；`include_child_tps` 預設 false，true 時寫成 `1`；陣列欄位用重複參數。
- 搜尋頁行為照 `plan-search.ts`：載入即查詢、搜尋後寫回網址（`replaceUrl`）、換 product 時清空 `category`、`component`、`plan` 並重載選項、只採用最後一次查詢結果。標籤與元件另以 `Tag.filter {case__in}`、`Component.filter {cases__in}` 取得並去重，沒有結果時不呼叫。
- 表格欄位與標籤文字照 `testcases/search.html` 的 `<th>`；`DataTable` 需要 `parent`，每列給 `null`。
- **選取模式**：網址有 `allow_select` 時 `selectable` 為 true 並顯示「Select」按鈕，按下呼叫 `sendToOpener(table.selectedIds())`；回傳 false 時 `notify.error`。沒有 `allow_select` 時 `selectable` 為 false。`sendToOpener` 呼叫 `win.opener.addTestCases(ids, win)`，`opener` 不存在、已關閉或沒有該函式時回傳 false，不丟例外。

- [ ] **Step 1: 寫失敗的測試**（`cases.spec.ts`，另在 `shared.spec.ts` 加 `sendToOpener`）

```ts
describe('case search query', () => {
  const plans = [{ id: 1, name: 'a', parent: null }, { id: 2, name: 'b', parent: 1 },
    { id: 3, name: 'c', parent: 2 }, { id: 4, name: 'd', parent: null }]
  const empty = formFromUrl(convertToParamMap({}))

  it('defaults', () => {
    expect(empty.include_product).toBe(true)
    expect(empty.include_child_tps).toBe(false)
    expect(empty.plan).toEqual([])
    expect(formToRpc(empty, plans)).toEqual({})
  })
  it('reads repeated parameters', () => {
    const form = formFromUrl(convertToParamMap({ priority: ['1', '2'], plan: '4', is_automated: 'true' }))
    expect(form.priority).toEqual(['1', '2'])
    expect(form.plan).toEqual(['4'])
  })
  it('ignores an invalid is_automated', () => {
    expect(formFromUrl(convertToParamMap({ is_automated: 'x' })).is_automated).toBe('')
  })
  it('round trip through the URL', () => {
    const form = { ...empty, summary: 'x', plan: ['1'], include_child_tps: true, include_product: false, product: '5' }
    const url = formToUrl(form)
    expect(url['include_product']).toBe('0')
    expect(url['summary']).toBe('x')
    expect(url['author']).toBeNull()
    expect(formFromUrl(convertToParamMap(JSON.parse(JSON.stringify(url, (_, v) => v ?? undefined))))).toEqual(form)
  })
  it('descendants of the selected plans', () => {
    expect(withChildPlans([1], plans)).toEqual([1, 2, 3])
    expect(withChildPlans([2, 4], plans)).toEqual([2, 4, 3])
    expect(withChildPlans([9], plans)).toEqual([9])
  })
  it('query', () => {
    expect(formToRpc({ ...empty, product: '5', before: '2026-01-02', run: '7', is_automated: 'false',
      tag: 'a, b', priority: ['1'], plan: ['1'], include_child_tps: true }, plans)).toEqual({
      category__product: '5', create_date__lte: '2026-01-02 23:59:59', executions__run__in: ['7'],
      is_automated: false, tag__name__in: ['a', 'b'], priority__in: ['1'], plan__in: [1, 2, 3]
    })
  })
  it('product only fills the lists', () => {
    expect(formToRpc({ ...empty, product: '5', include_product: false }, plans)).toEqual({})
  })
})

describe('sendToOpener', () => {
  it('passes the IDs and the window', () => {
    const addTestCases = vi.fn()
    const win = { opener: { addTestCases } } as unknown as Window
    expect(sendToOpener([1, 2], win)).toBe(true)
    expect(addTestCases).toHaveBeenCalledWith([1, 2], win)
  })
  it('no opener', () => {
    expect(sendToOpener([1], { opener: null } as unknown as Window)).toBe(false)
    expect(sendToOpener([1], { opener: { closed: true } } as unknown as Window)).toBe(false)
    expect(sendToOpener([1], { opener: {} } as unknown as Window)).toBe(false)
  })
})
```

另在 `shared.spec.ts` 既有的 `isInternal` 測試（沒有就新增）加上：`/case/1/`、`/cases/search/` 為 true，`/runs/1/`、`/casework/` 為 false。

- [ ] **Step 2: 執行確認失敗** — Run: `npm test`。Expected: FAIL，找不到 `./case-search-query`。

- [ ] **Step 3: 實作**：搬移 `unsaved.guard`、`isInternal`、`selectable`、`popup.service` 新函式、`cases.models.ts`、`cases.api.ts`、`case-search-query.ts`、`case-search.ts/html`、路由。

- [ ] **Step 4: 執行確認通過** — Run: `npm test && npm run lint && npm run build`。Expected: 全部成功。

- [ ] **Step 5: 手動確認**：啟動 Django（8000）與 `npm start`，開 `http://localhost:4200/cases/search/`：條件可查詢並寫回網址；`?allow_select=1&nonav=1` 顯示勾選欄與 Select 按鈕且沒有導覽。

- [ ] **Step 6: Commit** — `Add the TestCase search page`

---

### Task 4: 共用卡片：時間長度、屬性、缺陷

測試執行頁（階段 3）也會用到，所以放 `shared/`。

**Files:**
- Create: `frontend/src/app/shared/duration.ts`、`shared/properties-card.ts`、`shared/bugs-card.ts`
- Test: `frontend/src/app/shared/shared.spec.ts`

**Interfaces:**
- Consumes: `RpcService.call`、`NotifyService`、`MarkdownView`、`BootstrapService.can`。
- Produces:

```ts
// shared/duration.ts
export interface DurationParts { days: number, hours: number, minutes: number, seconds: number }
export function splitDuration(seconds: number | null): DurationParts
/** 全部為 0 時回 null；負數與非整數視為 0 */
export function joinDuration(parts: DurationParts): number | null
/** null 或 0 → '-'；93784 → '1d 02:03:04'；3600 → '01:00:00' */
export function formatDuration(seconds: number | null): string
// selector: app-duration-input；四個數字欄位（days 上限 9999）
export class DurationInput { label = input.required<string>(); value = input<number | null>(null); valueChange = output<number | null>() }

// shared/properties-card.ts
export interface PropertyRow { id: number, name: string, value: string }
export function groupProperties(rows: PropertyRow[]): { name: string, values: { id: number, value: string }[] }[]
/** 以第一個 = 分隔，兩邊去空白後皆不可為空，否則 null */
export function parseProperty(text: string): { name: string, value: string } | null
// selector: app-properties-card
export class PropertiesCard {
  model = input.required<string>()      // 'TestCase' → RPC TestCase.properties / add_property / remove_property
  attr = input.required<string>()       // 'case'
  objectId = input.required<number>()
  canAdd = input(false); canRemove = input(false)
}

// shared/bugs-card.ts — selector: app-bugs-card
export class BugsCard { query = input.required<object>() }   // TestExecution.get_links 的參數
```

需要決定的細節：
- 屬性 RPC：列表 `<model>.properties {[attr]: id}`；新增 `<model>.add_property [id, name, value]`；刪除整個屬性 `<model>.remove_property {[attr]: id, name}`；刪除單一值 `<model>.remove_property {pk}`。每次變更後重新載入。輸入格式錯誤時 `notify.error`，不呼叫 RPC。
- 缺陷卡列出 URL 連結；每列有資訊按鈕，按下時才呼叫 `Bug.details [url]`，以 `Map<url, {title, description}>` 快取，`description` 是 HTML，用 `<app-markdown-view [html]>` 顯示在該列下方。
- 卡片外觀照 `tags-card.ts`（`mat-card appearance="outlined"`、`<h2>` 標題、空清單顯示 `'No records found' | t`）。

- [ ] **Step 1: 寫失敗的測試**

```ts
describe('duration', () => {
  it('splits and joins', () => {
    expect(splitDuration(93784)).toEqual({ days: 1, hours: 2, minutes: 3, seconds: 4 })
    expect(splitDuration(null)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 })
    expect(joinDuration({ days: 1, hours: 2, minutes: 3, seconds: 4 })).toBe(93784)
    expect(joinDuration({ days: 0, hours: 0, minutes: 0, seconds: 0 })).toBeNull()
    expect(joinDuration({ days: -1, hours: 1.5, minutes: NaN, seconds: 5 })).toBe(5)
  })
  it('formats', () => {
    expect(formatDuration(null)).toBe('-')
    expect(formatDuration(0)).toBe('-')
    expect(formatDuration(3600)).toBe('01:00:00')
    expect(formatDuration(93784)).toBe('1d 02:03:04')
  })
})
describe('properties', () => {
  it('groups by name in the order of appearance', () => {
    expect(groupProperties([{ id: 1, name: 'os', value: 'linux' }, { id: 2, name: 'arch', value: 'x86' },
      { id: 3, name: 'os', value: 'mac' }])).toEqual([
      { name: 'os', values: [{ id: 1, value: 'linux' }, { id: 3, value: 'mac' }] },
      { name: 'arch', values: [{ id: 2, value: 'x86' }] }])
  })
  it('parses name=value', () => {
    expect(parseProperty(' os = linux ')).toEqual({ name: 'os', value: 'linux' })
    expect(parseProperty('url=a=b')).toEqual({ name: 'url', value: 'a=b' })
    expect(parseProperty('os')).toBeNull()
    expect(parseProperty('=x')).toBeNull()
    expect(parseProperty('os= ')).toBeNull()
  })
})
```

- [ ] **Step 2: 執行確認失敗** — Run: `npm test`。Expected: FAIL，找不到 `./duration`。
- [ ] **Step 3: 實作三個檔案。**
- [ ] **Step 4: 執行確認通過** — Run: `npm test && npm run lint`。
- [ ] **Step 5: Commit** — `Add shared duration, properties and bugs components`

---

### Task 5: 明細頁

**Files:**
- Create: `cases/case-detail.ts`、`case-detail.html`、`case-detail.scss`、`cases/case-executions.ts`、`cases/case-components.ts`、`cases/case-plans.ts`
- Modify: `cases/cases.routes.ts`
- Test: `cases/cases.spec.ts`

**Interfaces:**
- Consumes: `CasesApi.case`、`CaseDetailData`、`ExecutionData`（Task 3）；`PropertiesCard`、`BugsCard`、`formatDuration`（Task 4）；`TagsCard`、`AttachmentsCard`、`MarkdownView`、`ErrorPage`、`errorStatus`、`AppLink`、`Autocomplete`、`PlansApi.findPlans`。
- Produces:

```ts
// cases/case-executions.ts — selector: app-case-executions
export class CaseExecutions { groups = input.required<CaseDetailData['executions']>() }
// cases/case-components.ts — selector: app-case-components
export class CaseComponents { caseId = input.required<number>(); productId = input.required<number>(); canAdd = input(false); canRemove = input(false) }
// cases/case-plans.ts — selector: app-case-plans
export class CasePlans { caseId = input.required<number>(); canAdd = input(false); canRemove = input(false) }
/** 已在清單內的計畫不可再加入 */
export function canAddPlan(planId: number, current: { id: number }[]): boolean
```

需要決定的細節：
- 版面照 design.md §6「明細」：標題列 `TC-<id>: <summary>`，右側編輯按鈕（`menu` 含編輯網址時才顯示）與更多選單；左 2/3 為 Markdown、備註、執行紀錄；右 1/3 為基本資訊、屬性、缺陷、所屬計畫、標籤、元件、附件。載入與錯誤處理照 `plan-detail.ts`（`effect` 依 `id` 載入、忽略過期回應、`status` 非 0 時顯示 `<app-error-page>`、`page.setTitle`）。
- 基本資訊欄位與標籤文字照 `testcases/get.html`；時間長度用 `formatDuration`。
- 權限（`BootstrapService.can`）：標籤 `testcases.add_testcasetag` / `testcases.delete_testcasetag`；元件 `testcases.add_testcasecomponent` / `testcases.delete_testcasecomponent`；計畫 `testcases.add_testcaseplan` / `testcases.delete_testcaseplan`；屬性 `testcases.add_property` / `testcases.delete_property`；附件 `attachments.add_attachment`。
- `TagsCard`：`model="TestCase"`、`query = { case: id }`。`AttachmentsCard`：`model="TestCase"`，`(changed)` 時重載明細。`BugsCard`：`query = { execution__case: id, is_defect: true }`。
- 元件卡：列表 `Component.filter {cases: id}`；自動完成 `Component.filter {name__icontains, product}`（最少 3 字）；新增 `TestCase.add_component [caseId, name]`；移除 `TestCase.remove_component [caseId, componentId]`。
- 計畫卡：列表 `TestPlan.filter {cases: id}`，欄位 ID、名稱（連到 `/plan/<id>/`）、作者、類型、產品；加入用 `PlansApi.findPlans` 自動完成後 `TestPlan.add_case [planId, caseId]`；移除 `TestPlan.remove_case [planId, caseId]`，先用 `Dialogs.confirm`。
- 執行紀錄：每個計畫一個可展開區塊（預設收合），標題連到計畫；每筆顯示 `TE-<id>`、連到 `/runs/<runId>/` 的 `TR-<runId>: <摘要>`、狀態（圖示用 `status.icon` 的 Font Awesome class、顏色用 `status.color`）、測試者、結束時間、缺陷數與留言數；有缺陷或留言時可再展開看內容。

- [ ] **Step 1: 寫失敗的測試**

```ts
it('a plan can be added only once', () => {
  expect(canAddPlan(2, [{ id: 1 }])).toBe(true)
  expect(canAddPlan(1, [{ id: 1 }])).toBe(false)
})
```

- [ ] **Step 2: 執行確認失敗** — Run: `npm test`。
- [ ] **Step 3: 實作並加入路由 `:id`。**
- [ ] **Step 4: 執行確認通過** — Run: `npm test && npm run lint && npm run build`。
- [ ] **Step 5: 手動確認**（`http://localhost:4200/case/<id>/`）：各卡片增刪正常；以只有檢視權限的帳號開啟時沒有任何新增、刪除、編輯入口；不存在的 ID 顯示 404 頁。
- [ ] **Step 6: Commit** — `Add the TestCase page`

---

### Task 6: 新增與編輯頁

**Files:**
- Create: `cases/case-form.ts`、`cases/case-form.html`
- Modify: `cases/cases.routes.ts`
- Test: `cases/cases.spec.ts`

**Interfaces:**
- Consumes: `CasesApi.form/save/categories`、`CaseFormData`（Task 3）；`DurationInput`（Task 4）；`MarkdownEditor`、`Autocomplete`、`PopupService.addRelated`、`addProductUrl`、`addCategoryUrl`、`addTemplateUrl`、`unsavedGuard`、`HasUnsavedChanges`、`PlansApi.findCases`。
- Produces:

```ts
export class CaseForm implements OnInit, HasUnsavedChanges { id = input<string>() }
/** 把伺服器的欄位錯誤分給兩個表單，回傳不屬於任何欄位的訊息 */
export function assignErrors(errors: Record<string, string[]>, forms: AbstractControl[]): string[]
export function cancelUrl(id: string | undefined, fromPlan: Option | null): string
```

需要決定的細節：
- 結構照 `plan-form.ts`：`form`（`CaseValues` 的 15 個欄位，`summary`、`product`、`category`、`case_status`、`priority` 必填）與 `notifyForm`（七個布林加 `cc_list`）；三張卡「Basic information」、內容、通知；底部固定儲存列；`beforeunload` 與 `unsavedGuard`；`autosaveId = window.location.pathname`。
- `from_plan` 取自網址 query，載入時傳給 `api.form`，儲存時把 `data.fromPlan?.id` 傳給 `api.save`；有值時在摘要下方顯示連到 `/plan/<id>/` 的 `TP-<id>: <名稱>`。
- 換 product：清空 `category`，以 `api.categories(product)` 重載並選第一筆；只採用最後一次回應。
- 就地新增（有對應權限才顯示按鈕）：Product（`management.add_product`）、Category（`testcases.add_category`，需先選 product）、Template（`testcases.add_template`，只在新增頁；回呼只把新項目加入清單，不改內容）。
- Template 下拉只在新增頁顯示；選取時把 `text` 換成該範本內容並標記為 dirty。
- 摘要：新增頁用 `Autocomplete` 提示既有摘要（`PlansApi.findCases`，選取時把文字去掉 `TC-<id>: ` 前綴後填入）；編輯頁用一般輸入框。
- 儲存成功導向 `/case/<id>/`。400 時用 `assignErrors(errors, [form, notifyForm])`，剩餘訊息顯示在表單上方。
- `cancelUrl`：編輯 → `/case/<id>/`；有 `fromPlan` → `/plan/<fromPlan.id>/`；否則 `/`。

- [ ] **Step 1: 寫失敗的測試**

```ts
describe('case form', () => {
  it('assigns server errors to the form which has the field', () => {
    const fb = new FormBuilder().nonNullable
    const form = fb.group({ summary: [''] })
    const notify = fb.group({ cc_list: [''] })
    const others = assignErrors({ summary: ['a', 'b'], cc_list: ['c'], __all__: ['d'] }, [form, notify])
    expect(form.controls.summary.errors).toEqual({ server: 'a b' })
    expect(form.controls.summary.touched).toBe(true)
    expect(notify.controls.cc_list.errors).toEqual({ server: 'c' })
    expect(others).toEqual(['d'])
  })
  it('cancel', () => {
    expect(cancelUrl('5', null)).toBe('/case/5/')
    expect(cancelUrl(undefined, { id: 7, name: 'x' })).toBe('/plan/7/')
    expect(cancelUrl(undefined, null)).toBe('/')
  })
})
```

- [ ] **Step 2: 執行確認失敗** — Run: `npm test`。
- [ ] **Step 3: 實作並加入路由 `cases/new`、`case/:id/edit`。**
- [ ] **Step 4: 執行確認通過** — Run: `npm test && npm run lint && npm run build`。
- [ ] **Step 5: 手動確認**：`/cases/new/`、`/cases/new/?from_plan=<id>`、`/case/<id>/edit/` 全部欄位可儲存並讀回；摘要含 `<b>&"'` 儲存後不變；不合法的 CC 清單與不存在的預設測試者，錯誤顯示在欄位旁；有未儲存變更時離開會確認。
- [ ] **Step 6: Commit** — `Add the pages for creating and editing a TestCase`

---

### Task 7: 複製頁

**Files:**
- Create: `cases/case-clone.ts`
- Modify: `cases/cases.routes.ts`
- Test: `cases/cases.spec.ts`

**Interfaces:**
- Consumes: `CasesApi.cloneData/clone`、`CaseCloneData`（Task 3）。
- Produces:

```ts
export class CaseClone {}
/** 勾選狀態預設全選；回傳仍勾選的 ID，保持原順序 */
export function checkedIds(items: { id: number }[], unchecked: ReadonlySet<number>): number[]
```

需要決定的細節：
- 讀取網址的全部 `c` 參數呼叫 `api.cloneData`。`cases` 為空時顯示錯誤頁文字 `'At least one TestCase is required' | t`，不顯示表單。
- 兩個區段，標題照 `testcases/clone.html`（`Add new TC into TP`、`Selected TC`），每列一個 `mat-slide-toggle`，預設全開；沒有計畫時不顯示第一個區段。
- 送出時沒有任何案例被勾選 → `notify.error`，不呼叫 API。成功後若 `message` 非空先 `notify.info(message)`，再 `router.navigateByUrl(url)`（`/plan/...`、`/case/...` 都是站內）。400 的 `errors` 合併後 `notify.error`。送出期間停用按鈕。

- [ ] **Step 1: 寫失敗的測試**

```ts
it('checked IDs keep their order', () => {
  expect(checkedIds([{ id: 3 }, { id: 1 }, { id: 2 }], new Set([1]))).toEqual([3, 2])
  expect(checkedIds([], new Set())).toEqual([])
})
```

- [ ] **Step 2: 執行確認失敗** — Run: `npm test`。
- [ ] **Step 3: 實作並加入路由 `cases/clone`。**
- [ ] **Step 4: 執行確認通過** — Run: `npm test && npm run lint && npm run build`。
- [ ] **Step 5: 手動確認** AC2-6 的三種導向，以及從計畫頁案例清單的「Clone」進入。
- [ ] **Step 6: Commit** — `Add the page for cloning TestCases`

---

### Task 8: Django view 切換為殼頁

到這一步之前，正式網址仍由舊模板提供；本 task 完成後才改由 Angular 顯示。

**Files:**
- Modify: `tcms/testcases/views.py`、`tcms/testcases/tests/test_views.py`、`tcms/ui_api/menu.py`
- Test: `tcms/testcases/tests/test_views.py`、`tcms/ui_api/tests/test_bootstrap.py`

**Interfaces:**
- Consumes: `app_shell.html`（context 需要 `page_title`）。
- Produces: 無新介面；URL name 與類別名稱不變。

需要決定的細節：
- 五個 view 保留類別名稱與 decorator，`template_name = "app_shell.html"`、`http_method_names = ["get"]`，寫法照 `tcms/testplans/views.py`。`page_title` 用舊模板 `{% block title %}` 的字串：新增 `_("New Test Case")`、編輯 `_("Edit TestCase")`、複製 `_("Clone TestCase")`、搜尋用 `testcases/search.html` 的標題字串、明細為 `f"TC-{pk}: {summary}"`。
- `CloneTestCaseView` 改為 `TemplateView`，不再檢查 `c`（由 Angular 頁面提示）。
- 移除 `plan_from_request_or_none` 與不再使用的 import；移除前確認 `tcms/` 內沒有其他呼叫者。
- `menu.py` 的 `LINK_PERMISSIONS` 加上 `"testcases-search": "testcases.view_testcase"`。
- `test_views.py`：保留 `TestMultipleEmailField`。其餘測試中檢查 HTML 內容或以 POST 送表單者，改為檢查「有權限得 200 且使用 `app_shell.html`、沒有權限導向登入、POST 得 405」，寫法照 `tcms/testplans/tests/test_views.py`；原本驗證的儲存行為已由 Task 2 的測試涵蓋，確認每一項都有對應後才刪。

- [ ] **Step 1: 改寫測試**，至少包含：

```python
def test_show_new_page(self):            # 200，assertTemplateUsed "app_shell.html"
def test_does_not_create_via_post(self):  # 405，TestCase 數量不變
def test_show_edit_page(self):
def test_does_not_edit_via_post(self):    # 405
def test_edit_with_object_permission_only(self):   # 200
def test_get_title(self):                 # 回應含 f"<title>Kiwi TCMS - TC-{pk}: "
def test_get_not_found(self):             # 404
def test_show_search_page(self):
def test_show_clone_page(self):           # 帶或不帶 ?c= 都是 200
def test_without_permission_redirects_to_login(self):   # 五個網址各一次
```

`test_bootstrap.py` 加一筆：沒有 `testcases.view_testcase` 的使用者，選單不含 `reverse("testcases-search")`。

- [ ] **Step 2: 執行確認失敗** — Run: `python manage.py test tcms.testcases.tests.test_views tcms.ui_api.tests.test_bootstrap --settings=tcms.settings.test -v2`。Expected: FAIL（仍使用 `testcases/*.html`）。
- [ ] **Step 3: 實作。**
- [ ] **Step 4: 執行整個後端測試**

Run: `python manage.py test tcms --settings=tcms.settings.test`
Expected: 全數 PASS。若 `tcms/rpc/` 以外有測試因為檢查案例頁 HTML 而失敗，照 Step 1 的原則調整；`tcms/rpc/` 的測試失敗代表改壞了東西，不可調整測試。

- [ ] **Step 5: 手動確認**：`npm run build` 後只啟動 Django，五個網址由 Angular 顯示；未登入時導向登入並在登入後回到原頁；從舊的測試執行頁開啟案例選取視窗可傳回案例（AC2-3）。
- [ ] **Step 6: Commit** — `Render the TestCase pages with Angular`

---

### Task 9: 翻譯、移除舊碼與驗收

**Files:**
- Modify: `tcms/ui_api/strings.py`、`tcms/locale/en/LC_MESSAGES/django.po`、`tcms/locale/zh_TW/LC_MESSAGES/django.po`、`tcms/static/js/index.js`、`tcms/static/js/utils.js`、`tcms/static/js/jsonrpc.js`、`frontend/README.md`、`docs/requirements.md`
- Delete: `tcms/testcases/templates/testcases/`、`tcms/testcases/static/testcases/js/`

**Interfaces:** 無。

- [ ] **Step 1: 補翻譯**

列出 `frontend/src/app/cases/` 與本階段新增的 `shared/` 檔案中所有 `'...' | t` 與 `i18n.t('...')` 的 msgid，逐一在 `tcms/locale/en/LC_MESSAGES/django.po` 查找。找不到的加入 `strings.py` 的 `FRONTEND_STRINGS`（保持字母順序），並在 `en` 與 `zh_TW` 的 `django.po` 補上條目，`zh_TW` 要有譯文。
Run: `python manage.py compilemessages -l en -l zh_TW`。Expected: 無錯誤。

- [ ] **Step 2: 確認舊檔沒有其他引用**

Run: `git grep -n "testcases/js\|testcases/get.html\|testcases/search.html\|testcases/mutable.html\|testcases/clone.html\|page-testcases" -- . ":!tcms/locale" ":!docs"`
Expected: 只有即將刪除的檔案與 `index.js`。**以下共用檔不可刪**，測試執行頁與缺陷頁仍在使用：`tcms/templates/include/{tc_executions,properties_card,bugs_table,tags_card,attachments}.html`、`tcms/static/js/{properties,bugs,tags}.js`、`tcms/core/templates/widgets/duration.html`。

- [ ] **Step 3: 刪除舊模板與舊 JS**，移除 `index.js` 的三個 `pageTestcases*` 項目。

- [ ] **Step 4: 清掉沒人用的 export**

對 `utils.js` 與 `jsonrpc.js` 的每個 `export function`，用 `git grep -n "<名稱>" -- tcms` 檢查；只剩定義處的才刪（預期包含 `testCaseSummaryAutoComplete`，以及 Task 1 後只剩計畫頁用過的函式）。`tcms/package.json` 的套件不動：`bootstrap-duration-picker` 等仍被 `base.html` 或其他頁面載入。

- [ ] **Step 5: 建置與測試**

Run（在 `tcms/` 下）: `./node_modules/.bin/webpack && ./node_modules/.bin/eslint static/js`
Run（在 `frontend/` 下）: `npm test && npm run lint && npm run build`
Run: `python manage.py test tcms --settings=tcms.settings.test`
Expected: 全部成功。

- [ ] **Step 6: 文件**：`frontend/README.md` 第一段改為涵蓋 `/plan/`、`/case/`、`/cases/`；把本計畫的「階段 2 驗收標準」表格加到 `docs/requirements.md` §5 之後，並更新 §1.4 的「本次」標示。

- [ ] **Step 7: 逐條驗收 AC2-1 ~ AC2-10**，以 zh-TW 與 en 各走一次主要流程；確認瀏覽器 console 沒有 CSP 或 JavaScript 錯誤，舊的測試執行頁、缺陷頁與 Telemetry 頁仍正常（FR-18）。記錄每條的結果；有未通過者回到對應 task 修正，不要勾選。

- [ ] **Step 8: Commit** — `Remove the TestCase templates and JavaScript replaced by Angular`
