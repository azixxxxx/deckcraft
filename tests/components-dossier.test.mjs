import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { chromium } from 'playwright-core';
import { resolveChromeExecutable } from '../engine/compiler/capture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function buildBundle() {
  const entry = `
    import '${path.join(ROOT, 'engine/stage/runtime.js').replace(/\\/g, '/')}';
    import '${path.join(ROOT, 'engine/components/register.js').replace(/\\/g, '/')}';
  `;
  const stubPlugin = {
    name: 'stub-stage3d',
    setup(build) {
      build.onResolve({ filter: /stage3d\.js$/ }, () => ({
        path: path.join(ROOT, 'engine/webgl/stage3d-stub.js'),
      }));
    },
  };
  const result = await esbuild.build({
    stdin: {
      contents: entry,
      resolveDir: ROOT,
      loader: 'js',
    },
    bundle: true,
    write: false,
    format: 'iife',
    minify: false,
    plugins: [stubPlugin],
  });
  const baseCss = await fs.readFile(path.join(ROOT, 'engine/stage/base.css'), 'utf8');
  const densityCss = await fs.readFile(path.join(ROOT, 'engine/stage/density.css'), 'utf8');
  return {
    js: result.outputFiles[0].text,
    baseCss,
    densityCss,
  };
}

function buildTestHtml({ js, baseCss, densityCss, exportMode = true }) {
  // Slide 1: ~530-word 3Q2026-04 layout (<dc-dossier-split> + <dc-card-matrix cols="3" rows="2" sync-footer="true">)
  const railSpec = {
    kicker: '3Q2026 · Глобальный срез',
    title: 'Шесть структурных сдвигов корпоративного AI в 2026 году',
    paragraphs: [
      'Переход от **изолированных пилотов** к промышленной эксплуатации сместил фокус CFO и продуктовых директоров с лицензий на **полную стоимость владения (TCO)**, управляемость рисков, стабильность SLA и фактическую скорость окупаемости инвестиций.',
      'В зрелых вертикалях лидируют компании, объединившие **собственные контуры данных** с дисциплиной автоматической оценки качества моделей на каждом релизе, прозрачной телеметрией и жёсткими финансовыми квотами на инференс.',
      'Ключевой барьер масштабирования в 3Q2026 сместился из области базовых моделей в **интеграцию с ERP, CRM, биллингом и комплаенсом**, где ручные согласования съедают до половины ожидаемого операционного эффекта.',
    ],
    bullets: [
      '**Консолидация стека:** переход от 12 точечных вендоров к 2–3 базовым корпоративным платформам с единым шлюзом доступа.',
      '**Фокус на маржу:** приоритет сценариев с измеримым и подтверждённым вкладом в EBIT за горизонт 6–9 месяцев.',
    ],
    summary:
      '**Вывод для портфеля:** побеждают вертикальные решения с встроенным контролем качества, предсказуемой юнит-экономикой и готовыми коннекторами к корпоративным системам.',
  };

  // Deliberately vary card body word counts slightly across the 6 cards to stress-test sync-footer alignment
  const matrixSpec = {
    items: [
      {
        icon: 'cpu',
        title: 'Оркестрация мультиагентных контуров в проде',
        body: 'Компании заменяют одиночные чат-интерфейсы **детерминированными графами задач**, где каждая стадия имеет жёсткий бюджет токенов, валидацию схем ответа и автоматический откат при деградации метрик качества. В финансовых и телеком-командах это снижает долю ручных эскалаций на **28–35%** уже в первом квартале эксплуатации, а прозрачное логирование шагов упрощает внутренний аудит и разбор инцидентов.',
        footer: 'Примеры: **JPMorgan** (кредитный скоринг), **Klarna** (маршрутизация обращений).',
      },
      {
        icon: 'shield',
        title: 'Приватный инференс и суверенные контуры данных',
        body: 'Регуляторные требования ускоряют перенос критичных нагрузок на **локальные GPU-кластеры** и гибридные облака с полной изоляцией персональных данных. Команды информационной безопасности внедряют автоматическую маскировку PII до вызова моделей, контроль утечек и единый реестр корпоративных промптов с версионированием.',
        footer: 'Примеры: **Deutsche Telekom** (on-prem), **CoreBank Cloud** (суверенный контур).',
      },
      {
        icon: 'chart',
        title: 'Юнит-экономика и маршрутизация малых моделей',
        body: 'Вместо универсальных флагманов для всех запросов архитекторы строят **каскадные маршрутизаторы**: до **70% типовых операций** уходят в квантованные модели 7B–14B, а тяжёлые модели подключаются только для сложных рассуждений. Такой подход сокращает чек за инференс в **3,2 раза** без потери точности на бизнес-бенчмарках и позволяет масштабировать сервис на всю клиентскую базу.',
        footer: 'Примеры: **Shopify** (каскадный роутинг), **Stripe** (классификация тикетов).',
      },
      {
        icon: 'database',
        title: 'Корпоративный RAG поверх живых транзакций',
        body: 'Статические базы знаний уступают место **гибридному поиску** с правами доступа уровня строки (RBAC) и индексацией изменений в реальном времени. Обновление тарифов, регламентов, договоров и статусов заказов попадает в контекст модели за считанные секунды, что радикально снижает галлюцинации на устаревших корпоративных документах.',
        footer: 'Примеры: **ServiceNow** (ITSM-база), **Atlassian** (поиск по Confluence).',
      },
      {
        icon: 'code',
        title: 'Инженерные ассистенты полного цикла SDLC',
        body: 'Эффект от AI в разработке сместился с автодополнения строк на **автоматизацию код-ревью, миграций и генерации регрессионных тестов**. Лидеры измеряют не принятые подсказки, а сокращение **lead time от задачи до релиза** и снижение числа инцидентов в продакшене. Наибольший прирост скорости наблюдается при рефакторинге унаследованных монолитов и обновлении зависимостей.',
        footer: 'Примеры: **Amazon Q** (миграция Java), **Uber** (автотесты микросервисов).',
      },
      {
        icon: 'scale',
        title: 'Переход к оплате за измеримый бизнес-результат',
        body: 'Корпоративные заказчики отказываются от модели оплаты «за рабочее место» в пользу **outcome-based тарифов**: оплата за закрытый тикет, обработанный документ или подтверждённую экономию затрат. Это дисциплинирует поставщиков решений, ускоряет согласование бюджетов и выравнивает долгосрочные стимулы внедрения.',
        footer: 'Примеры: **Intercom Fin** ($0,99/тикет), **Salesforce Agentforce** (за диалог).',
      },
    ],
  };

  const propSpec = {
    totalLabel: 'Структура целевого пула эффекта',
    totalValue: '4,8 млрд ₽',
    totalNote: 'Годовой потенциал к 2028 году',
    segments: [
      { label: 'Контакт-центр', share: 42, sub: '2,0 млрд ₽', color: '#1E5AA8' },
      { label: 'Разработка ПО', share: 29, sub: '1,4 млрд ₽', color: '#5B8FD9' },
      { label: 'Продажи B2B', share: 13, sub: '0,6 млрд ₽', color: '#FF0032' },
      { label: 'Бэк-офис', share: 10, sub: '0,5 млрд ₽', color: '#0891B2' },
      { label: 'Комплаенс', share: 6, sub: '0,3 млрд ₽', color: '#94A3B8' },
    ],
    breakdown: {
      columns: [
        { key: 'stream', label: 'Направление', width: '34%' },
        { key: 'effect', label: 'Эффект', align: 'right', width: '20%' },
        { key: 'note', label: 'Ключевой драйвер и источник' },
      ],
      focusRows: [0],
      rows: [
        {
          stream: '**Контакт-центр и чат**',
          effect: '2,0 млрд ₽',
          note: [{ text: 'Автоматизация 55% обращений, ', bold: false }, { text: 'отчёт 3Q2026', href: 'https://example.com/report' }],
        },
        {
          stream: 'Инженерная платформа',
          effect: '1,4 млрд ₽',
          note: 'Сокращение цикла релиза и автогенерация **регрессионных тестов**',
        },
      ],
    },
  };

  const rangeSpec = {
    title: 'Диапазон NPV по сценариям внедрения',
    unit: 'млрд ₽, 2026–2029',
    min: -1.5,
    max: 6.5,
    zeroLine: true,
    items: [
      {
        label: 'Базовый портфель AI',
        sub: 'При текущем темпе интеграции',
        low: 0.8,
        base: 3.1,
        high: 5.4,
        lowLabel: '+0,8',
        baseLabel: 'База: +3,1',
        highLabel: '+5,4',
      },
      {
        label: 'Сценарий задержки GPU',
        sub: 'Сдвиг ввода кластера на 9 мес.',
        low: -0.9,
        base: 1.4,
        high: 3.2,
        lowLabel: '−0,9',
        baseLabel: 'База: +1,4',
        highLabel: '+3,2',
      },
    ],
  };

  const formulaSpec = {
    title: 'Декомпозиция целевого эффекта на EBIT',
    subtitle: 'Модель 2028',
    terms: [
      { op: '', val: '4,8 млрд ₽', label: '**Валовой операционный эффект** по 5 стримам', basis: 'Бизнес-кейс 3Q2026', href: 'https://example.com/model' },
      { op: '−', val: '1,1 млрд ₽', label: 'Инференс, облако и **поддержка MLOps**', basis: 'Оценка CloudOps' },
      { op: '−', val: '0,6 млрд ₽', label: 'Амортизация CAPEX и лицензии', basis: 'Финмодель, 36 мес.' },
    ],
    result: {
      op: '=',
      val: '+3,1 млрд ₽',
      label: '**Чистый вклад в EBIT** в целевом году',
      basis: 'Маржа эффекта 64,6%',
      accent: true,
    },
  };

  const waterfallSpec = {
    type: 'waterfall',
    title: 'Мост EBIT портфеля, 2026 → 2028',
    unit: 'млрд ₽',
    items: [
      { label: 'База 2026', value: 12.0, type: 'total' },
      { label: 'Контакт-центр', value: 2.0, type: 'delta' },
      { label: 'SDLC и ИТ', value: 1.4, type: 'delta' },
      { label: 'Продажи B2B', value: 0.6, type: 'delta' },
      { label: 'OPEX / GPU', value: -1.1, type: 'delta' },
      { label: 'CAPEX аморт.', value: -0.6, type: 'delta' },
      { label: 'Итого 2028', value: 14.3, type: 'total' },
    ],
  };

  const kpiSpec = {
    variant: 'hero-columns',
    hero: {
      value: '64,6%',
      caption: 'Операционная маржа портфеля **AI-инициатив** после выхода на целевую мощность',
    },
    columns: [
      { value: '14 мес.', label: 'Окупаемость', desc: 'Дисконтированный срок возврата **CAPEX**', confidence: 3 },
      { value: '3,2×', label: 'Снижение TCO', desc: 'Каскадный роутинг малых моделей', confidence: 2 },
      { value: '100%', label: 'Суверенность', desc: 'Обработка PII внутри контура', confidence: 3 },
    ],
  };

  const findingsSpec = {
    variant: 'dual-layer-2col',
    items: [
      { body: '**Единый реестр промптов** снижает риск утечки данных на 40%.' },
      { body: '**Каскадная маршрутизация** экономит до 70% затрат на токены.' },
      { body: '**Коннекторы ERP** критичны для окупаемости за 9 месяцев.' },
      { body: '**Outcome-based тарифы** выравнивают KPI вендора и заказчика.' },
      { body: '**Автотесты качества** предотвращают регрессию при смене весов.' },
      { body: '**Локальный инференс** обязателен для финансового контура.' },
    ],
  };

  const rowDossierSpec = {
    items: [
      {
        logoText: 'OpenAI',
        badgeText: 'Frontier',
        positionSummary: '**Флагманские reasoning-модели** и корпоративный API',
        bullet: 'Высокое качество сложных задач, но **высокая стоимость токена** и ограничения по суверенному контуру.',
        accent: true,
      },
      {
        logoText: 'Qwen / DeepSeek',
        badgeText: 'Open Weights',
        positionSummary: '**Открытые веса** для приватного GPU-кластера',
        bullet: 'Оптимальное соотношение **цена/качество** для каскадного инференса и локального развёртывания.',
      },
    ],
  };

  const donutSpec = {
    type: 'donut',
    title: 'Распределение бюджета',
    centerValue: '1,7 млрд',
    centerLabel: 'OPEX + CAPEX',
    segments: [
      { label: 'GPU-инференс', value: 48, color: '#1E5AA8' },
      { label: 'Команда MLOps', value: 32, color: '#FF0032' },
      { label: 'Интеграция', value: 20, color: '#94A3B8' },
    ],
  };

  const hbarSpec = {
    type: 'bar-horizontal',
    title: 'Экономия по стримам',
    unit: 'млн ₽',
    target: 1200,
    targetLabel: 'Порог: 1 200',
    categories: ['Контакт-центр', 'Разработка', 'B2B-продажи', 'Бэк-офис'],
    series: [{ values: [2000, 1400, 620, 480], highlightIndices: [0, 1] }],
  };

  return `<!doctype html>
<html lang="ru"${exportMode ? ' class="dc-export"' : ''}>
<head>
  <meta charset="utf-8" />
  <title>DeckCraft V2 Dossier Components Test</title>
  <style>${baseCss}</style>
  <style>${densityCss}</style>
  <style>
    :root {
      --dc-bg: #F2F4F8;
      --dc-surface: #FFFFFF;
      --dc-fg: #1D2023;
      --dc-muted: #5C6470;
      --dc-accent: #FF0032;
      --dc-accent-2: #1E5AA8;
      --dc-border: rgba(29, 32, 35, 0.14);
      --dc-font-display: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      --dc-font-body: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    }
  </style>
</head>
<body>
  <main class="dc-deck">
    <section id="s1" class="dc-slide" data-density="deep-dossier">
      <header class="dc-header">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h1 class="dc-title">Ключевые сдвиги корпоративного AI: 6 драйверов эффективности</h1>
          <a href="#2" data-slide-jump="2" class="test-jump-link" style="font-size:16px;color:var(--dc-accent-2);">К экономике →</a>
        </div>
      </header>
      <div class="dc-body">
        <dc-dossier-split rail="28%">
          <script type="application/json">${JSON.stringify(railSpec)}</script>
          <dc-card-matrix cols="3" rows="2" sync-footer="true">
            <script type="application/json">${JSON.stringify(matrixSpec)}</script>
          </dc-card-matrix>
        </dc-dossier-split>
      </div>
      <footer class="dc-footer dc-footer--ruled">
        <span data-role="footnote">Источник: анализ публичных отчётов 3Q2026 и внутренние бенчмарки внедрения.</span>
        <span data-role="footnote">01 / 03</span>
      </footer>
    </section>

    <section id="s2" class="dc-slide" data-density="dossier">
      <header class="dc-header">
        <h1 class="dc-title">Экономика портфеля: структура эффекта, сценарии и мост EBIT</h1>
      </header>
      <div class="dc-body" style="gap:18px;">
        <dc-proportion-bar>
          <script type="application/json">${JSON.stringify(propSpec)}</script>
        </dc-proportion-bar>
        <div class="dc-split-50-50">
          <div style="display:flex;flex-direction:column;gap:14px;min-height:0;">
            <dc-scenario-range variant="table-list">
              <script type="application/json">${JSON.stringify(rangeSpec)}</script>
            </dc-scenario-range>
            <dc-formula-chain>
              <script type="application/json">${JSON.stringify(formulaSpec)}</script>
            </dc-formula-chain>
          </div>
          <div class="dc-data-stage">
            <dc-chart type="waterfall">
              <script type="application/json">${JSON.stringify(waterfallSpec)}</script>
            </dc-chart>
          </div>
        </div>
      </div>
      <footer class="dc-footer dc-footer--ruled">
        <span data-role="footnote">Модель 2026–2029, цены без НДС.</span>
        <span data-role="footnote">02 / 03</span>
      </footer>
    </section>

    <section id="s3" class="dc-slide" data-density="structured">
      <header class="dc-header">
        <h1 class="dc-title">Контрольные метрики, выводы и карта поставщиков</h1>
      </header>
      <div class="dc-body" style="gap:18px;">
        <dc-kpi-strip variant="hero-columns">
          <script type="application/json">${JSON.stringify(kpiSpec)}</script>
        </dc-kpi-strip>
        <div class="dc-split-60-40">
          <div style="display:flex;flex-direction:column;gap:14px;min-height:0;">
            <dc-findings-grid variant="dual-layer-2col">
              <script type="application/json">${JSON.stringify(findingsSpec)}</script>
            </dc-findings-grid>
            <dc-row-dossier>
              <script type="application/json">${JSON.stringify(rowDossierSpec)}</script>
            </dc-row-dossier>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;min-height:0;">
            <div class="dc-data-stage">
              <dc-chart type="donut">
                <script type="application/json">${JSON.stringify(donutSpec)}</script>
              </dc-chart>
            </div>
            <div class="dc-data-stage">
              <dc-chart type="bar-horizontal">
                <script type="application/json">${JSON.stringify(hbarSpec)}</script>
              </dc-chart>
            </div>
          </div>
        </div>
      </div>
      <footer class="dc-footer dc-footer--ruled">
        <span data-role="footnote">Сводный лист контрольных компонентов.</span>
        <span data-role="footnote">03 / 03</span>
      </footer>
    </section>
  </main>
  <script>${js}</script>
</body>
</html>`;
}

async function launchBrowser() {
  const exePath = await resolveChromeExecutable();
  return chromium.launch({
    ...(exePath ? { executablePath: exePath } : {}),
    headless: true,
    args: ['--headless=new', '--disable-dev-shm-usage'],
  });
}

test('DeckCraft V2 dossier components, density, sync-footer, and charts render cleanly in Playwright', async () => {
  const bundle = await buildBundle();
  const html = buildTestHtml({ ...bundle, exportMode: true });
  const browser = await launchBrowser();

  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.addInitScript(() => {
      window.__DECKCRAFT_CAPTURE__ = true;
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      if (window.__SLIDE_READY__) await window.__SLIDE_READY__;
    });

    const report = await page.evaluate(() => {
      const readyFlag = window.__SLIDE_READY__;
      const slides = Array.from(document.querySelectorAll('.dc-slide'));

      // Slide 1 metrics: word count, scrollHeight, sync-footer line alignment, <strong> rendering
      const s1 = slides[0];
      const s1Words = (s1.innerText || '').trim().split(/\s+/).filter(Boolean).length;
      const s1RawStars = (s1.innerText || '').includes('**');
      const s1StrongCount = s1.querySelectorAll('strong').length;
      const s1Cards = Array.from(s1.querySelectorAll('.dc-dossier-card'));

      // Group cards by visual row and measure [data-sync-line="footer"] top spread
      const rowGroups = [];
      for (const card of s1Cards) {
        const cTop = card.getBoundingClientRect().top;
        const rule = card.querySelector('[data-sync-line="footer"]');
        const rTop = rule ? rule.getBoundingClientRect().top : null;
        let grp = rowGroups.find((g) => Math.abs(g.top - cTop) < 40);
        if (!grp) {
          grp = { top: cTop, ruleTops: [] };
          rowGroups.push(grp);
        }
        grp.ruleTops.push(rTop);
      }
      const rowSpreads = rowGroups.map((g) => {
        const min = Math.min(...g.ruleTops);
        const max = Math.max(...g.ruleTops);
        return { count: g.ruleTops.length, spreadPx: Number((max - min).toFixed(3)) };
      });

      // Slide 2 metrics: proportion-bar, editorial table, scenario-range, formula-chain, waterfall chart
      const s2 = slides[1];
      const pbSegs = s2.querySelectorAll('dc-proportion-bar .dc-pb-seg[data-export="shape"]').length;
      const pbStaggered = s2.querySelectorAll('dc-proportion-bar .dc-pb-lbl-cell.is-staggered').length;
      const editorialTable = s2.querySelector('dc-proportion-bar table.dc-table-el.is-editorial');
      const editorialStrong = editorialTable ? editorialTable.querySelectorAll('td strong').length : 0;
      const editorialLinks = editorialTable ? editorialTable.querySelectorAll('td a[href]').length : 0;

      const srTrack = s2.querySelectorAll('dc-scenario-range .dc-sr-track[data-export="shape"]').length;
      const srEllipses = s2.querySelectorAll('dc-scenario-range [data-shape="ellipse"]').length;
      const srZero = s2.querySelectorAll('dc-scenario-range .dc-sr-zero[data-export="shape"]').length;

      const fcRows = s2.querySelectorAll('dc-formula-chain .dc-fc-row').length;
      const fcRules = s2.querySelectorAll('dc-formula-chain [data-export="shape"]').length;
      const fcLinks = s2.querySelectorAll('dc-formula-chain a[href]').length;

      const wfSvg = s2.querySelector('dc-chart[type="waterfall"] svg.dc-chart-svg');
      const wfBars = wfSvg ? wfSvg.querySelectorAll('.dc-wf-bar').length : 0;
      const wfConnectors = wfSvg ? wfSvg.querySelectorAll('.dc-wf-connector').length : 0;

      // Slide 3 metrics: kpi-strip, findings-grid, row-dossier, donut, bar-horizontal
      const s3 = slides[2];
      const kpiConfBars = s3.querySelectorAll('dc-kpi-strip .dc-ks-conf-bar[data-export="shape"]').length;
      const findingsParity = Boolean(s3.querySelector('dc-findings-grid [data-parity-group="findings"]'));
      const rowsParity = Boolean(s3.querySelector('dc-row-dossier [data-parity-group="rows"]'));
      const donutCircles = s3.querySelectorAll('dc-chart[type="donut"] svg circle').length;
      const hbarPaths = s3.querySelectorAll('dc-chart[type="bar-horizontal"] svg path').length;

      return {
        readyFlag,
        slideScrollHeights: slides.map((s) => s.scrollHeight),
        s1Words,
        s1RawStars,
        s1StrongCount,
        s1CardCount: s1Cards.length,
        s1Icons: s1.querySelectorAll('.dc-cm-icon svg').length,
        rowSpreads,
        pbSegs,
        pbStaggered,
        hasEditorialTable: Boolean(editorialTable),
        editorialStrong,
        editorialLinks,
        srTrack,
        srEllipses,
        srZero,
        fcRows,
        fcRules,
        fcLinks,
        hasWfSvg: Boolean(wfSvg),
        wfBars,
        wfConnectors,
        kpiConfBars,
        findingsParity,
        rowsParity,
        donutCircles,
        hbarPaths,
      };
    });

    assert.deepEqual(errors, [], `Expected zero browser errors, got: ${errors.join('; ')}`);
    assert.equal(report.readyFlag, true, 'window.__SLIDE_READY__ must be true');
    assert.ok(report.s1Words >= 480 && report.s1Words <= 640, `Expected ~530-word dossier slide, got ${report.s1Words} words`);
    assert.ok(report.slideScrollHeights[0] <= 1080, `Slide 1 overflowed: scrollHeight=${report.slideScrollHeights[0]} > 1080`);
    assert.ok(report.slideScrollHeights[1] <= 1080, `Slide 2 overflowed: scrollHeight=${report.slideScrollHeights[1]} > 1080`);
    assert.ok(report.slideScrollHeights[2] <= 1080, `Slide 3 overflowed: scrollHeight=${report.slideScrollHeights[2]} > 1080`);

    assert.equal(report.s1CardCount, 6, 'Expected 6 cards in 3x2 matrix');
    assert.equal(report.s1Icons, 6, 'Expected 6 monochrome SVG icons in card matrix');
    assert.equal(report.rowSpreads.length, 2, 'Expected 2 visual rows in 3x2 matrix');
    for (const [idx, row] of report.rowSpreads.entries()) {
      assert.equal(row.count, 3, `Row ${idx + 1} should have 3 cards`);
      assert.ok(
        row.spreadPx <= 1.5,
        `Row ${idx + 1} [data-sync-line="footer"] top spread ${row.spreadPx}px exceeds 1.5px`
      );
    }

    assert.equal(report.s1RawStars, false, 'No raw ** markers should remain in rendered text');
    assert.ok(report.s1StrongCount >= 12, `Expected **bold** rendered as <strong>, got ${report.s1StrongCount}`);

    // Proportion bar + embedded editorial table
    assert.equal(report.pbSegs, 5, 'Expected 5 proportion bar shape segments');
    assert.ok(report.pbStaggered >= 1, 'Expected narrow segments (< 14%) to auto-stagger');
    assert.equal(report.hasEditorialTable, true, 'Expected editorial table inside proportion-bar');
    assert.ok(report.editorialStrong >= 2, 'Expected <strong> inside editorial table cells');
    assert.ok(report.editorialLinks >= 1, 'Expected <a href> inside editorial table cells');

    // Scenario range
    assert.equal(report.srTrack, 2, 'Expected 2 scenario range tracks');
    assert.equal(report.srEllipses, 6, 'Expected 6 ellipse dots (low/base/high x 2)');
    assert.equal(report.srZero, 2, 'Expected zero-line hairlines on both rows');

    // Formula chain
    assert.equal(report.fcRows, 4, 'Expected 3 term rows + 1 result row');
    assert.ok(report.fcRules >= 4, 'Expected hairline dividers in formula chain');
    assert.equal(report.fcLinks, 1, 'Expected clickable source link in formula chain');

    // Waterfall chart
    assert.equal(report.hasWfSvg, true, 'Expected waterfall SVG');
    assert.equal(report.wfBars, 7, 'Expected 7 waterfall bars');
    assert.equal(report.wfConnectors, 6, 'Expected 6 waterfall connector hairlines');

    // Additional components on Slide 3
    assert.equal(report.kpiConfBars, 9, 'Expected 3x3 confidence bars in dc-kpi-strip');
    assert.equal(report.findingsParity, true, 'Expected data-parity-group="findings"');
    assert.equal(report.rowsParity, true, 'Expected data-parity-group="rows"');
    assert.equal(report.donutCircles, 3, 'Expected 3 ring segments in donut chart');
    assert.equal(report.hbarPaths, 4, 'Expected 4 bars in horizontal bar chart');
  } finally {
    await browser.close();
  }
});

test('All density tiers enforce body >= 18px and all chart types + kpi/findings variants render without errors', async () => {
  const bundle = await buildBundle();
  const tiers = ['sculptural', 'editorial', 'structured', 'dossier', 'deep-dossier', 'sheet'];
  const chartSpecs = [
    {
      type: 'bar',
      title: 'Выручка',
      categories: ['2024', '2025', '2026'],
      series: [{ values: [10.4, 14.8, 19.2], highlightIndices: [2], highlightColor: '#FF0032' }],
    },
    {
      type: 'line',
      title: 'Динамика маржи',
      area: true,
      categories: ['1Q', '2Q', '3Q', '4Q'],
      series: [
        { name: 'Факт', values: [22.5, 25.1, 28.4, 31.0], area: true },
        { name: 'План', values: [21.0, 23.0, 26.0, 29.0] },
      ],
    },
    {
      type: 'stacked-bar',
      title: 'Структура затрат',
      categories: ['2025', '2026', '2027'],
      series: [
        { name: 'GPU', values: [400, 620, 810] },
        { name: 'Команда', values: [310, 380, 420] },
      ],
    },
    {
      type: 'stacked-100',
      title: 'Доли каналов',
      categories: ['2025', '2026'],
      series: [
        { name: 'Онлайн', values: [60, 74] },
        { name: 'Офлайн', values: [40, 26] },
      ],
    },
  ];

  const html = `<!doctype html>
<html lang="ru" class="dc-export">
<head>
  <meta charset="utf-8" />
  <style>${bundle.baseCss}</style>
  <style>${bundle.densityCss}</style>
  <style>:root { --dc-bg: #F2F4F8; --dc-surface: #FFFFFF; --dc-fg: #1D2023; --dc-muted: #5C6470; --dc-accent: #FF0032; --dc-border: rgba(29,32,35,0.14); }</style>
</head>
<body>
  <main class="dc-deck">
    ${tiers
      .map(
        (t) => `<section class="dc-slide" data-density="${t}">
          <h1 class="dc-title">Типографика ${t}</h1>
          <p class="tier-body">Контрольный абзац текста плотности ${t}.</p>
          <span data-role="footnote" class="tier-foot">Сноска ${t}</span>
        </section>`
      )
      .join('\n')}
    <section class="dc-slide" data-density="structured">
      <div class="dc-body" style="gap:16px;">
        <dc-kpi-strip variant="meta-strip">
          <script type="application/json">${JSON.stringify({
            items: [
              { label: 'Горизонт', value: '2026–2029' },
              { label: 'Ставка WACC', value: '18,5%' },
              { label: 'CAPEX', value: '1,2 млрд ₽' },
              { label: 'IRR', value: '42,0%' },
            ],
          })}</script>
        </dc-kpi-strip>
        <div class="dc-balanced-grid">
          ${chartSpecs
            .map(
              (c) => `<div class="dc-data-stage" style="height:280px;">
                <dc-chart type="${c.type}">
                  <script type="application/json">${JSON.stringify(c)}</script>
                </dc-chart>
              </div>`
            )
            .join('\n')}
        </div>
        <dc-findings-grid variant="numbered-rail">
          <script type="application/json">${JSON.stringify({
            items: [
              { title: 'Контроль TCO', body: 'Жёсткие квоты на **инференс** по командам.' },
              { title: 'Единый шлюз', body: 'Аудит промптов и **маскировка PII**.' },
            ],
          })}</script>
        </dc-findings-grid>
      </div>
    </section>
  </main>
  <script>${bundle.js}</script>
</body>
</html>`;

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript(() => {
      window.__DECKCRAFT_CAPTURE__ = true;
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      if (window.__SLIDE_READY__) await window.__SLIDE_READY__;
    });

    const res = await page.evaluate(() => {
      const bodies = Array.from(document.querySelectorAll('.tier-body')).map((el) => ({
        tier: el.closest('.dc-slide').getAttribute('data-density'),
        fontSize: parseFloat(getComputedStyle(el).fontSize),
      }));
      const foots = Array.from(document.querySelectorAll('.tier-foot')).map((el) => ({
        tier: el.closest('.dc-slide').getAttribute('data-density'),
        fontSize: parseFloat(getComputedStyle(el).fontSize),
      }));
      const svgs = Array.from(document.querySelectorAll('dc-chart')).map((c) => ({
        type: c.getAttribute('type'),
        hasSvg: Boolean(c.querySelector('svg.dc-chart-svg')),
        hasComma: (c.querySelector('svg')?.textContent || '').includes(','),
        data: c.getDeckData()?.type,
      }));
      return {
        ready: window.__SLIDE_READY__,
        bodies,
        foots,
        svgs,
        metaSlots: document.querySelectorAll('dc-kpi-strip .dc-ks-meta-slot').length,
        railRows: document.querySelectorAll('dc-findings-grid .dc-fg-rail-row').length,
      };
    });

    assert.deepEqual(errors, []);
    assert.equal(res.ready, true);
    for (const b of res.bodies) {
      assert.ok(b.fontSize >= 18, `Body font size for ${b.tier} must be >= 18px, got ${b.fontSize}px`);
    }
    for (const f of res.foots) {
      assert.ok(f.fontSize >= 16, `Footnote font size for ${f.tier} must be >= 16px, got ${f.fontSize}px`);
    }
    assert.equal(res.svgs.length, 4);
    for (const s of res.svgs) {
      assert.equal(s.hasSvg, true, `Expected SVG for chart type ${s.type}`);
      assert.equal(s.data, s.type, `Expected getDeckData().type === ${s.type}`);
    }
    assert.equal(res.svgs[0].hasComma, true, 'Expected Russian decimal comma formatting on bar chart');
    assert.equal(res.metaSlots, 4);
    assert.equal(res.railRows, 2);
  } finally {
    await browser.close();
  }
});

test('Live presentation runtime supports dynamic stage dims (a4-portrait), DeckCraft API, and [data-slide-jump]', async () => {
  const bundle = await buildBundle();
  const html = buildTestHtml({ ...bundle, exportMode: false }).replace(
    '<html lang="ru">',
    '<html lang="ru" data-stage="a4-portrait">'
  );
  const browser = await launchBrowser();

  try {
    const context = await browser.newContext({ viewport: { width: 1000, height: 1000 } });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      if (window.__SLIDE_READY__) await window.__SLIDE_READY__;
    });

    const before = await page.evaluate(() => {
      const api = window.DeckCraft;
      const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dc-scale'));
      const deckRect = document.querySelector('.dc-deck').getBoundingClientRect();
      return {
        hasApi:
          typeof api.seed === 'number' &&
          typeof api.rand === 'function' &&
          typeof api.next === 'function' &&
          typeof api.prev === 'function' &&
          typeof api.gotoSlide === 'function' &&
          api.slideCount === 3,
        scale,
        expectedScale: Math.min(1000 / 1191, 1000 / 1684),
        deckW: Math.round(deckRect.width),
        deckH: Math.round(deckRect.height),
        activeIdx: Array.from(document.querySelectorAll('.dc-slide')).findIndex((s) =>
          s.classList.contains('is-active')
        ),
      };
    });

    assert.equal(before.hasApi, true, 'window.DeckCraft must expose seed, rand, next, prev, gotoSlide, slideCount');
    assert.ok(
      Math.abs(before.scale - before.expectedScale) < 0.005,
      `Expected A4 portrait scale ~${before.expectedScale.toFixed(4)}, got ${before.scale}`
    );
    assert.equal(before.activeIdx, 0, 'Initial active slide should be index 0');

    // Click [data-slide-jump="2"] link and verify smooth slide transition
    await page.click('.test-jump-link');
    const afterJump = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.dc-slide')).findIndex((s) => s.classList.contains('is-active'))
    );
    assert.equal(afterJump, 1, 'Clicking [data-slide-jump="2"] should activate slide index 1');

    // Test DeckCraft.next() and DeckCraft.prev()
    const afterNav = await page.evaluate(() => {
      window.DeckCraft.next();
      const idxNext = Array.from(document.querySelectorAll('.dc-slide')).findIndex((s) =>
        s.classList.contains('is-active')
      );
      window.DeckCraft.prev();
      const idxPrev = Array.from(document.querySelectorAll('.dc-slide')).findIndex((s) =>
        s.classList.contains('is-active')
      );
      return { idxNext, idxPrev };
    });
    assert.equal(afterNav.idxNext, 2);
    assert.equal(afterNav.idxPrev, 1);
  } finally {
    await browser.close();
  }
});
