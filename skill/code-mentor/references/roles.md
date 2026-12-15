# 檔案角色標籤：工具怎麼猜（`files[path].role`）

要確認工具會把某個檔案猜成哪一類、或要決定哪些檔案得手動指定 `files[path].role` 時才讀。平常不用讀：標籤由工具依路徑猜，猜錯才填。

工具由上往下取第一個符合的。16 類加「其他」的完整名稱在 `plan.md` 的骨架範例。

| role | .NET | Java／Kotlin（Spring） | Python（Django／FastAPI） | Go | Ruby（Rails）／PHP（Laravel） | 前端 |
|---|---|---|---|---|---|---|
| 測試 | `Tests/`、`*Tests.cs` | `src/test/`、`*Test.java` | `tests/`、`test_*.py` | `*_test.go` | `spec/`、`*_spec.rb`、`*Test.php` | `*.test.ts`、`__tests__/` |
| 產生檔 | `Migrations/`、`*.Designer.cs`、Snapshot | — | `alembic/versions/`、`*_pb2.py` | `*.pb.go`、`go.sum` | `db/migrate/`、`db/schema.rb`、`composer.lock` | lockfile、`*.min.js`、`*.g.dart` |
| 前端頁面 | `Views/*.cshtml`、`Pages/` | `views/*.jsp` | — | — | `*.blade.php`、`views/*.erb` | `pages/`、`views/`、`page.tsx`、`+page.svelte` |
| 前端元件 | `.razor` | — | — | — | — | `.tsx`／`.jsx`／`.vue`／`.svelte`／`.astro`、`*.component.ts` |
| API 入口 | `*Controller.cs` | `*Controller.java` | `views.py`、`urls.py`、`routers/` | `routes/` | `*Controller.php`、`routes.rb` | — |
| 跨模組契約 | `IntegrationEvent/` | `.proto`、`.avsc`、`.graphqls`（各語言共用） |||||
| 規則 | `*Rules.cs`、`*Policy.cs`、`Domain/Models/` | `*Validator.java`、`*Policy.java` | `*_policy.py` | `*_rule.go` | `policies/` | — |
| Handler | `*Handler.cs` | `*Handler.java` | `handler.py` | `handler.go` | — | — |
| API DTO | `*Request|Response|View|Dto.cs` | `*Request|Response|Dto.java` | `serializers.py`、`schemas.py` | `*_dto.go` | `Http/Requests/` | — |
| Entity | `Domain/Entities/`、`Domain/Enums/` | `*Entity.java`、`entity/` | `models.py`、`models/` | `models/`、`*_model.go` | `app/models/`、`app/Models/` | — |
| 後端 Service | `*Service.cs`、`*Repository.cs` | `*Service.java`、`*Repository.java`、`*Dao.java` | `*_service.py` | `*_service.go`、`*_repository.go` | `*Service.php` | — |
| DB 設定 | `Configurations/`、`*Context.cs` | `persistence.xml` | `alembic.ini` | — | `config/database.php`、`database.yml` | `knexfile`、`drizzle.config`、`ormconfig` |
| 設定／資料 | `.csproj`、`.json`、`.config` | `pom.xml`、`.gradle`、`.properties` | `requirements*.txt`、`Pipfile`、`.toml` | `go.mod` | `Gemfile`、`.yml` | `.json`、`.toml`、`Dockerfile`、`Makefile` |

| role | Rust | C／C++ | Vue（含 Nuxt） |
|---|---|---|---|
| 測試 | `tests/`、`benches/`、`*_test.rs` | `tests/`、`*_test.cpp`、`*_unittest.cc` | `*.spec.ts`、`__tests__/` |
| 產生檔 | `Cargo.lock`、Diesel `src/schema.rs` | `*.pb.cc`、`*.pb.h` | lockfile |
| 前端頁面 | — | — | `pages/`、`views/`、`layouts/` 的 `.vue`、`app.vue` |
| 前端元件 | — | — | 其他 `.vue` |
| 前端 Service | — | — | `composables/`、`stores/`（Pinia）、`use*.ts` |
| API 入口 | `routes/` | — | Nuxt `server/api/`、`server/routes/` |
| Handler | `handler(s).rs`、`handlers/` | `*handler.cpp` | — |
| Entity | `models/`、`model.rs` | — | — |
| 後端 Service | `*_service.rs`、`*_repo.rs` | `*_service.cpp`、`*_repository.hpp` | — |
| 設定／資料 | `Cargo.toml`、`build.rs` | `CMakeLists.txt`、`*.cmake`、`meson.build`、`conanfile`、`vcpkg.json` | `package.json`、`nuxt.config.ts` |

- 表中是常見慣例，不是完整清單。專案用別的命名（例：Go 的 `internal/user/repo.go`）時，用 `files[path].role` 指定；同一種命名很多檔時，先檢查第一個檔是否猜對，猜錯就逐一指定。
