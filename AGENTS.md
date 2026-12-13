# Электропроводка коттеджа

По-русски. Начни с `git status --short --branch` и `git rev-parse HEAD`. Работай в текущей ветке. Сохраняй чужие правки. Для грязной модели сначала сохрани отдельную копию исходных данных. Рабочая модель — эскиз двух этажей. Заказчик принимает инженерные решения.

## Локальная правка

1. `node house.mjs search "розетки гостиной"`, затем `node house.mjs inspect b20_hs`. Короткий ID точки и узла иногда совпадает, уточни `nodes:U_C1`. Везде есть `--json`. Подробности по запросу через `--verbose`.
2. `dependencies ID`, `neighbors ID --radius 500`, `explain c10`, `conflicts --zone hall`, `decisions --zone kitchen` запускаются с тем же префиксом. Прочти нужное правило из [состояния](docs/state.md) и документа области. Подробности в [контексте](docs/context.md). Подложки `src/underlays.js` не читать.
3. Собери [план](docs/edit.md), например `[{"op":"move-box","id":"b20_hs","x":5100},{"op":"move","key":"nodes","id":"Q20","x":5100}]`. `node house.mjs preview plan.json` не пишет. Для [вариантов](docs/optimization.md) — `node house.mjs optimize box b20_hs --lock PANEL --limit 3 --out snapshots/options.json`. Для [сравнения](docs/areas/view.md) — `node house.mjs scene b20_hs --plan snapshots/options.json --out snapshots/hall.html`.
4. После проверки результата `node house.mjs apply plan.json` или `apply snapshots/options.json --pick 1`. Отмена последней записи — `undo`. Есть [прямая правка данных](docs/data.md), UTF-8 LF. Концы и имена меняются, ID сохраняются.
5. Быстро — `node house.mjs validate ID --mode local`, затем `--mode affected`. Перед приёмкой — `npm run check`, `node tools/compare.mjs git:<база>`, после правок вида — `npm run check:all`, для раскладки — снимки с общей камерой. Для кода и проверок — `npm test`. [Инструменты](docs/tools.md). Текущие числа — `node house.mjs report`.

Сохраняй [решения](docs/decisions.md), [вопросы](docs/open-questions.md), все проверки и границы исключений. Только осевые пути вдоль конструкций, один спуск, без крюков, ступеней и штроб в балке. В полу первого этажа только три линии острова. Свет и силовые раздельно, до четырёх кабелей в стопке. КР на потолке в стороне от трасс, только с ветвлением, до четырёх кабелей, только свет 1,5 мм² — до пяти. Не повышай автоматы.

Обновляй изменившиеся факты и причины. Локальный коммит только своих файлов с обоснованием, проверками и влиянием на метраж и закупку. В ответе дай результат, проверки, разницу, хеш. Push, публикация и синхронизация только по отдельному поручению. [Архитектура](docs/architecture.md) и [примеры](docs/scenarios.md) по необходимости.
