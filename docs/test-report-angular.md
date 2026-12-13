# Angular 前端階段 1 測試報告

> 第 2 輪（最終輪，AC-1 至 AC-19）。分支 `feature/angular-frontend`，**驗收 commit `3373445c9`**
> （含 BUG-1 修正 `d43606e5d` 與步驟 6 移除舊模板與舊 JS）。映像檔 `kiwitcms:angular-p1` 由 3373445c9 重建
> （`docker build` EXIT 0，映像內 `tests/check-build` 通過），容器 `kiwi-ng-*` 全部重建並重新灌資料後執行。
> 第 1 輪（commit `d43606e5d`，AC-1 至 AC-18）的結果已在本輪全部重跑並一致。
> 測試檔 commit `e2dba0148`（只新增 `tcms/ui_api/tests/test_acceptance.py`）。
> SSO 的報告在 `docs/test-report.md`，與本檔無關。

## 1. 總結

| 項目 | 結果 |
|---|---|
| 瀏覽器驗收（Chrome headless，映像檔由 3373445c9 建置，全新容器與種子資料） | 19 支腳本共 470 項通過，0 項產品問題（ac4b 的時鐘項目在 31 秒等待時有一半機率跨不到分鐘邊界，是腳本問題，改為等 62 秒後通過，見 §5） |
| 前端 lint / 單元測試 / production build | 通過 / 59 通過 / 通過（initial 509.91 kB） |
| tcms 的 webpack 建置（步驟 6 後） | `compiled successfully`，bundle 內沒有 `pageTestplans` |
| Django `tcms.ui_api.tests.test_acceptance`（tester 新增） | 27 通過 |
| Django 全部測試（`--settings=tcms.settings.test`，單執行緒，commit 3373445c9） | 跑 1057 個，failures=2、errors=4、skipped=53；4 個 error 是環境問題，2 個 failure 是上傳目錄殘留檔案造成的測試污染，清掉後單獨重跑通過（見 §4） |
| Bug | BUG-1（已修正，已複測通過）；本輪沒有新增 bug |
| 未通過的 AC | 無（AC-1 至 AC-19 全數通過，AC-7 的 zh-TW 為已知問題） |

AC-7 的 zh-TW 是已知問題，待使用者決定，沒有計為 bug。

## 2. 逐條驗收標準

| AC | 結果 | 對應測試 / 步驟 |
|---|---|---|
| AC-1 | 通過 | `npm run lint`（All files pass linting）、`npm test`（4 檔 59 測試）、`npm run build`（initial 509.91 kB）。`tsconfig.json` 為 `strict: true`、`strictTemplates: true`。計畫頁載入的 JS 沒有 jQuery、bundle、patternfly，`window.jQuery` 不存在（ac16） |
| AC-2 | 通過（BUG-1 修正後） | ac2：`/plan/search/`、`?name=beta&is_active=0`、`/plan/new/`、`/plan/1/`、`/plan/1/some-slug`、`/plan/1/edit/`、`/plan/1/clone/`、`?p=2&p=3`、`?tree=1` 各自直接開啟與重新整理，網址與內容皆正確；站內點連結（含 Edit、Clone、Deep clone、計畫樹）網址保留結尾斜線且內容正確；上一頁／下一頁正常。Django：`test_url_layout_is_unchanged` |
| AC-3 | 通過 | ac2：未登入開 `/plan/1/?x=1` 導向 `/accounts/login/?next=/plan/1/%3Fx%3D1`，登入後回到 `/plan/1/?x=1`；new、search、edit、clone 同樣導向登入。Django：`test_anonymous_is_sent_to_login_and_back` |
| AC-4 | 通過 | ac4：`regular`（只有 `view_testplan`）與 `viewer` 看不到編輯鈕、Clone、Deep clone、物件權限、刪除、排序、加入案例、標籤輸入、附件上傳、案例選單、選單中的新增連結；直接開 new、edit、clone 被擋（導向登入，與舊行為相同，見 §6 R-1）；`/ui-api/plans/form/`（GET、POST）、`/<id>/form/`（GET、POST）、`/<id>/clone/`、`/ui-api/attachments/<id>/delete/` 皆 403，RPC `TestPlan.update` 被拒。物件層級：`objuser` 只對 TP-1 有 view 權限，可開 TP-1，TP-3 被擋，search 被擋，API TP-1 為 200、TP-3 為 403；只對 TP-2 有 change 權限者可開 `/plan/2/edit/` 與 `/ui-api/plans/2/form/`。Django：`TestReadOnlyUser`、`TestShellPages.test_object_level_*` |
| AC-5 | 通過 | ac5：預設伺服器選單有缺陷項目；另起容器 `kiwi-ng-web-nobug`（`KIWI_DISABLE_BUGTRACKER=yes`）時選單沒有任何 `/bugs/` 連結，其他項目仍在；`?nonav=1` 在 search、detail、edit、clone 皆不顯示導覽，站內換頁後仍隱藏；從計畫頁經側邊選單到舊頁（`/cases/search/`）後按上一頁回到 Angular 計畫頁；舊頁的 navbar 連到 `/plan/new/`、`/plan/search/` 可正常開啟。ac4b：頂列使用者、語言、說明選單、側邊選單標示目前頁、窄螢幕漢堡鈕、登出 |
| AC-6 | 通過 | ac6：session 過期後，RPC 操作、儲存表單（ui-api POST）、搜尋、站內換頁都導向 `/accounts/login/?next=...`，登入後回到原頁；cookie 全部遺失（含 CSRF）後儲存有明確結果（不無聲失敗）；不存在的計畫：直接開啟為 Django 404 頁，站內導覽為「Page not found」頁；ui-api 回 404 JSON（超大 id 也是 404 不是 500）；ui-api 500 顯示錯誤頁、403 顯示禁止頁；RPC 錯誤、RPC HTTP 500、網路中斷都會跳出 snackbar |
| AC-7 | en、fr 通過；zh-TW 已知問題 | ac7：Accept-Language 為 en 時選單與計畫頁為英文；為 fr 時選單、計畫頁、更多選單（Modifier、Dupliquer、Supprimer…）為法文，`<html lang>` 正確。fr 中仍為英文的字串（分頁器「Items per page」、匯出鈕、「Deep clone」、Material 以外的 easymde 工具列、選單的「Search Test Executions」等）是 `fr` 的 `.po` 沒有這些 msgid，需求只驗收繁中與英文，故不計為 bug。zh-TW：Django 對應到 `zh-hant`，tcms 翻譯目錄叫 `zh_TW`，不會翻譯，舊頁面相同，待決定 |
| AC-8 | 通過 | ac8、ac8b：name（含不分大小寫）、product、version（隨 product 重載、清除 product 時清掉）、type、author（前綴）、default_tester、tag（單一、逗號分隔任一）、建立日期 before／after（含邊界：同一天、`23:59:59`、`00:00:30`）、is_active 關閉（只列停用，且畫刪除線）。網址參數 name、tag（可重複）、product、is_active、author、default_tester、after、before 皆帶入表單並查詢；搜尋後把條件寫回網址。父計畫在結果中時子計畫預設收合、不占筆數；展開兩層（1 > 2 > 3）縮排正確；父列只有部分子計畫符合時顯示警告圖示，全符合時沒有；排序只作用於頂層，子列跟著父列；勾選多筆（5、6）按複製導向 `/plan/5/clone/?p=6`；沒有勾選時提示；收合後被隱藏的已勾選子列不會被複製 |
| AC-9 | 通過 | ac9、Django `TestFormContract`：新增與編輯全部欄位（name、product、version、type、parent、extra_link、text、is_active）與五個通知設定都能儲存並讀回；五個通知設定各自單獨開啟、全部相反、混合型態皆正確；`is_active` 關閉可建立、可編輯、可再開啟（編輯表單開啟時開關為關）；必填欄位空白、網址格式錯誤顯示在欄位旁（`mat-error`）；`javascript:`、`data:`、`vbscript:` 被伺服器拒絕；author 不接受前端傳入；父計畫自動完成接受 `TP-1`、`1`、`Root`，且排除自己；輸入未選取父計畫時阻擋儲存；有未儲存變更離開時詢問；就地新增的 Product、Version（popup）建立後自動選取，且能用於建立計畫 |
| AC-10 | 通過 | ac10：資訊面板（作者、建立時間、Product 連結、版本、類型、參考連結）、Markdown、計畫樹（目前節點的祖先展開，可展開子節點）、進行中的執行（最新 5 筆、不含已結束，連結正確）、更多／Inactive 連結；選單連結（Edit、Clone、Deep clone、History、Object permissions、Delete）與舊頁相同且可開啟；標籤新增（Enter、＋按鈕）、重複不新增、3 字以上自動完成、重新整理後保留、刪除並由伺服器確認；附件上傳（檔名含中文、重音、`&`）、下載內容一致、重新整理後仍在、刪除需確認且可取消、同檔上傳兩次列兩筆；他人的附件在無權限者眼中沒有刪除鈕 |
| AC-11 | 通過 | ac11a–d：案例清單篩選（Summary、Status、Automated、Priority、Category、Author、Default tester、Reviewer、Component、Tag；Component／Tag 走伺服器；快速連續輸入只採用最後結果）、排序（各欄位、升降冪）、全選只選可見列；單筆與批次改狀態、優先級、預設測試者、審查者（prompt 對話框，無效使用者顯示錯誤且不變更，取消不變更）；批次只套用在「已選且可見」；批次部分失敗時彙總（`1 / 3`）且其餘照常更新；未確認案例阻擋建立執行（單選、混選都擋，沒選有提示），已確認的導向 `/runs/from-plan/1/?c=1&c=2` 且頁面可開；被篩選隱藏的已選案例不影響；複製案例、新案例、案例編輯連結正確；拖曳排序：取消還原、沒變更不呼叫 RPC、儲存時依序 `update_case_order`（0、10、20）、重新整理後保留、儲存失敗時提示並由伺服器重載；移除（確認、取消、單筆與批次，只解除關聯）；快速加入（不重複、鍵盤選取、未選取按加入無動作）；進階搜尋 popup 加入（已存在者略過，popup 關閉）；展開案例顯示內容、附件、元件、標籤、留言；僅未確認案例可新增與刪除留言，留言中的 script／onerror 被移除 |
| AC-12 | 通過 | ac12：單筆（Link：連結同一批案例；Clone：產生新案例）、改 Product 後版本重設、「是否為父計畫」切換、空名稱阻擋；多筆導向搜尋頁；Deep clone 產生三個計畫且父子關係為新 id、導向新根計畫；從有父計畫的子樹 Deep clone 時，新根掛在原父計畫下；失敗與重試：第 2 列失敗時只顯示該列錯誤、其他列有成功圖示，重試只呼叫一次 `TestPlan.clone`，不重複建立，最後父子關係與導向正確；設定 parent 步驟失敗後重試不再呼叫 clone；多筆複製失敗後重試同理 |
| AC-13 | 通過 | ac13：CSV（BOM、標題、全部結果而非只有當頁、字串原樣引號）、Excel（有效的 xlsx、列數 = 全部結果 + 標題、內容正確）、PDF（有效 PDF）、列印（開新視窗呼叫 `print()`，列數正確，內容已跳脫）；欄位顯示可隱藏／顯示，匯出遵守隱藏欄位；欄位排序、分頁；`print` 媒體樣式隱藏導覽與工具列 |
| AC-14 | 通過 | ac14、Django `test_special_characters_*`：名稱 `<b>&"'`（以及含 `&amp;`、`&lt;`、全形字、中文者）在詳細頁、搜尋、複製頁、標題、編輯表單都原樣顯示，編輯後不改儲存；含 `<img onerror>`、`<script>` 的名稱不會執行；Markdown 含 script、iframe、`javascript:` 連結、svg onload、form、details ontoggle、math/mtext、style 等，詳細頁、留言、編輯器預覽、並排預覽、即時預覽、自動儲存草稿還原都沒有執行（逐一檢查 DOM 沒有危險元素與屬性）；標籤名稱含 HTML 以文字顯示 |
| AC-15 | 通過 | `tcms.rpc` 全部測試通過（未修改）；全部 1030 個 Django 測試中只有環境問題的 4 個 error（§4）。被修改的既有測試只有 `tcms/testplans/tests/{tests,test_views,test_new_plan}.py`，見 §6 R-3 |
| AC-16 | 通過 | `docker build -t kiwitcms:angular-p1 .` 成功（developer 兩次、tester 於 d43606e5d 與 3373445c9 各一次，EXIT 0，映像內 `tests/check-build` 通過）；啟動後 `/plan/search/`、`/plan/new/`、`/plan/1/`、`/plan/1/edit/`、`/plan/1/clone/?tree=1` 的 console 沒有任何 error／warning（排除第三方 ethicalads、plausible 的訊息；這兩個外部資源是舊頁面也有的），沒有 inline script 與 inline 事件屬性 |
| AC-17 | 通過 | ac17：`/`、`/cases/search/`、`/case/1/`、`/case/1/edit/`、`/cases/new/`、`/runs/search/`、`/runs/7/`、`/runs/new/`、`/bugs/search/`、`/bugs/new/`、telemetry 三頁、`/accounts/admin-users/`、`/admin/`、`/accounts/login/` 都正常且保留 navbar；舊頁的連結可到 Angular 計畫頁並用上一頁返回；Django：`test_fake_plugin_page_which_extends_base_html`（繼承 `base.html` 的外掛頁面）、`test_plugin_menu_is_part_of_the_bootstrap_menu`（外掛三層選單進入 Angular 選單）、`test_legacy_pages_still_use_base_html`。舊頁 console 的 `grappelli is not defined` 與 CSP inline script 錯誤在未改的 kiwi_web（使用者既有容器，只讀取登入頁）上同樣存在，與本案無關 |
| AC-18 | 通過 | initial：`main-*.js` 493.8 kB + css 16.1 kB = 509.7 kB（< 1 MB，build 的 budget 也通過）。計畫搜尋頁不載入 pdfmake、easymde；easymde（348 kB）只在 new／edit 載入；pdfmake（867 kB）與字型（855 kB）只在按 PDF 後才載入 |
| AC-19 | 通過 | 在 3373445c9：`tcms/testplans/` 已沒有 `static/`、`templates/`（映像內 site-packages 的 `tcms/testplans/` 也沒有）；`tcms/static/js/index.js` 沒有 testplans 的 import 與 `page-testplans-*` handler；Grep 全 repo 沒有舊檔案或舊 class 的殘留參考（只剩設計文件的說明）；`tcms` 的 `webpack` 建置 `compiled successfully`、ESLint 無錯誤、bundle 內 `pageTestplans` 為 0；`docker build` 含 `tests/check-build` EXIT 0；`tcms.testplans.tests.test_tree_view_html`（`TestPlan.tree_view_html()` 仍保留給它用）通過；其他頁面不受影響：ac17 23 項（`/`、案例、執行、缺陷、telemetry、使用者、admin、登入頁、外掛頁）全數通過，Django 全部測試只有 §4 的環境與污染項目 |

## 3. Bug 清單

| 編號 | 對應 | 摘要 | 狀態 |
|---|---|---|---|
| BUG-1 | AC-2、FR-2 | 站內點 Edit、Clone、Deep clone（網址帶結尾斜線）顯示「Page not found」，直接開啟則正常。原因：`navigateByUrl('/plan/1/edit/')` 把結尾斜線當成多一個空路徑段，`:id/edit`、`:id/clone` 對不上。 | 已修正（d43606e5d，新增 `SlashUrlSerializer` 與 `routing.spec.ts`），複測通過：ac2、ac10、ac12 都在站內點選這些連結 |

## 4. 回歸結果

- 前端（3373445c9）：`npm run lint` 通過；`npm test` 4 檔 59 測試通過；`npm run build` 通過（initial 509.91 kB）。
- Django 全部測試（`.venv\Scripts\python.exe manage.py test tcms --settings=tcms.settings.test`，不加 `--parallel`，1057 個，耗時約 30 分鐘）：failures=2、errors=4、skipped=53，其餘通過。
  - `tcms.core.tests.test_collectstatic` 3 個 error：WinError 1314（環境問題，與本案無關）。
  - `tcms.issuetracker.tests.test_gitlab_ce` 1 個 error：該檔在 repo 中是指向 `test_gitlab_ee.py` 的 symlink，在 Windows 上被簽出成純文字檔，無法匯入（環境問題，與本案無關）。
  - 2 個 failure：`tcms.bugs.tests.test_api.TestBugAddAttachment.test_with_permission` 與 `tcms.rpc.tests.test_testplan.TestAddAttachmentPermissions.test_with_permission`（`file_url.endswith(file_name)` 失敗）。原因是這些測試把檔案寫到 git 忽略的 `uploads/`，而且不清除；前幾輪（含 developer 與我第 1 輪）的殘留檔 `report.txt` 讓 Django 把新檔改名為 `report_ciA5PNk.txt`。我把 `uploads/` 移到 scratchpad 後單獨重跑這兩個測試類（4 個測試）：OK。這是既有測試的污染問題，與本案無關；第 1 輪時 `uploads/` 還是乾淨的，所以當時沒有出現。這兩個測試沒有被修改（`tcms.rpc` 的測試檔未動）。
  - 用 `--parallel` 時，上述 WinError 會讓測試 runner 出現 `cannot pickle 'traceback'`，所以改為單執行緒。
- `tcms.ui_api`：developer 的 39 個加上 tester 的 27 個，共 66 個，皆通過。`tcms.testplans.tests.test_tree_view_html` 通過。
- 瀏覽器（3373445c9）逐支腳本通過數：ac16 10、ac2 38、ac4 60、ac5 17、ac6 20、ac7 2、ac8 34、ac8b 10、ac9 44、ac10 34、ac11a 27、ac11b 30、ac11c 20、ac11d 10、ac12 34、ac13 16、ac14 32、ac17 23、ac4b 9，共 470，0 項產品問題。

## 5. 測試腳本與資料的問題（非產品問題）

以下失敗是腳本或測試資料造成，已修正腳本，沒有發修正單：
1. ac8 `default_tester=alice`：種子資料讓 TP-1 的 TC-2 預設測試者為 alice，所以 TP-1 也應該符合，預期值改為 `[1, 5]`。
2. ac17 從執行頁連到計畫頁：腳本點到第一個 `/plan/new/` 連結，改點 `/plan/<id>/`。
3. ac4：登入但沒有權限者開 `/plan/new/` 等，被 Django 的 `permission_required` 導向登入頁（舊行為，見 R-1），腳本改為接受這個結果。
4. ac4b 時鐘：伺服器時間為 HH:mm，腳本只等 31 秒，約一半機率沒跨過分鐘邊界而誤判；改為等 62 秒，通過。

## 6. 其他風險與觀察

- R-1（既有行為，需決定是否在後續階段處理）：已登入但沒有權限者直接開 `/plan/new/`、`/plan/<id>/edit/`、`/plan/<id>/clone/`、搜尋頁，Django 的 `permission_required`（沒有 `raise_exception`）會導向登入頁，登入頁沒有說明為何被導回。FR-5「403 有明確提示」只在站內導覽（Angular 的禁止頁）與 ui-api 403 時成立。舊頁相同，所以不是退步。
- R-2：物件層級只有 view 權限的使用者（`objuser`）開啟計畫時，案例清單顯示「No records found」，因為 RPC `TestCase.filter` 要求全域 `testcases.view_testcase`；錯誤只出現在 snackbar 一下子（顯示的是最後一個 RPC 的錯誤「Authentication failed when calling "Tag.filter"」）。清單空白會誤導使用者，建議在案例清單載入失敗時在清單內顯示錯誤。舊頁面行為相同。
- R-3：developer 刪除或改寫了 `tcms/testplans/tests/` 中檢查舊 Django 表單的測試（例如 `test_plan_create_new_active`、`test_with_invalid_product_shows_error`、`test_notify_formset_invalid`）。它們測的是 POST 表單而不只是 HTML，AC-15 允許調整的範圍是「檢查計畫頁 HTML 者」。對應的行為已由 `tcms/ui_api/tests/test_plan_form.py` 與本次的 `test_acceptance.py` 涵蓋，請 lead 確認這樣的替換可接受。
- R-4：`ng_assets` 與 `angular.json` 的 `deployUrl` 固定為 `/static/ng/`；若部署時 `STATIC_URL` 不是 `/static/`，入口檔會改寫但延遲載入的 chunk 仍依 `/static/ng/` 載入。
- R-5：CSV 匯出沒有處理以 `=`、`+`、`-`、`@` 開頭的儲存格（CSV 公式注入）。舊版 DataTables 匯出也沒有處理，列為風險。
- R-6：PDF 使用 pdfmake 內建字型，中文字會缺字（developer 已知，舊版相同）。我只確認 PDF 檔有效，沒有檢視內容。
- R-7：側邊選單「Search Test Executions」等選單文字在 fr 為英文，因為 `MENU_ITEMS` 的 msgid 沒有 fr 翻譯，舊頁相同。
- R-8：頂列的伺服器時間為 HH:mm，每分鐘才變一次（與舊頁相同）。
- 測試期間 DB 為 tmpfs，容器重建後資料會消失；腳本與種子資料放在 scratchpad，`seed.py`、`seed2.py`…`seed4.py` 為建立資料用。

## 7. 如何重現

- 環境：`docker rm -f kiwi-ng-web kiwi-ng-db`，再 `bash <scratchpad>/env.sh`，灌入 `seed.py`、`seed2.py`、`seed3.py`、`seed4.py`。
- 瀏覽器腳本：`<scratchpad>/pw/ac/*.js`，以 `runall.sh` 依序執行（ac2、ac4、ac5、ac6、ac7、ac8、ac8b、ac9、ac10、ac11a–d、ac12、ac13、ac14、ac16、ac17、ac4b）。
- Django：`.venv\Scripts\python.exe manage.py test tcms.ui_api --settings=tcms.settings.test`
