# نظام التصميم كما هو مستخدم

هذا استخراج لما يستخدمه الكود فعلاً، لا تصميم جديد. القواعد المكتوبة في CLAUDE.md هي المرجع؛ هنا ما يطبّقها، وأين يخرج الكود عنها.

## 1. الألوان

- **الوضع** على `<html data-theme>`: دافئ (الافتراضي)، داكن، فاتح، زجاجي، أو حسب الجهاز (`lib/colorMode.js`). إعداد واحد للموقع واللوحة والبوابة.
- **المتغيرات** (`tailwind.config.js`): كل لون في اللوحة متغير CSS، بثلاث مجموعات:
  - `--t-<لون>-<درجة>` للنص؛
  - `--b-<لون>-<درجة>` للأسطح والحدود والحلقات؛
  - `--l-*` للخطوط.

  لذلك `text-gray-800` يفتح في الداكن بينما `bg-gray-50` يغمق، والزر `bg-primary-600 text-white` يبقى كما هو.
- **العائلات:** primary = أخضر (اللون الأساسي للمنصة)، accent = أزرق، وgray/slate محايدان، وألوان الحالة red/amber/green/blue.
- **الصفحة:** `--page`، و`--tint-keep` لثيمات صفحات المدارس (`lib/schoolThemes.js`).
- **الطباعة** تستخدم ألوان الوضع الفاتح دائماً (إيصالات وشهادات).
- **الحد الأدنى للنص:** `text-gray-600` للنص والنص التوضيحي. صار النص التوضيحي يتبع ذلك في كل الأوضاع (L4-003).
- **الاستثناءات المقبولة:** ألوان hex في `BrandMark.jsx` (الشعار) وفي بيانات ثيمات المدارس.

## 2. الخط

- **Cairo** بأربعة أوزان فقط: 400، 500، 700، 800 (`index.css`). كل وزن إضافي تحميل إضافي على بيانات الجوال.
- **الأحجام:** سلّم Tailwind القياسي. `text-xs` شائع (170 استخداماً)، و`text-[10px]`/`text-[11px]` في 5 مواضع.

## 3. الأشكال

| العنصر | الفئة |
|---|---|
| بطاقة (لوحة وموقع) | `bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm` |
| بطاقة (البوابة) | `bg-white rounded-3xl shadow-sm` (مظهر تطبيق الهاتف) |
| زر | `rounded-xl` |
| حقل | `inputClass` (`rounded-xl`) أو `smallInputClass` (`rounded-lg`) من `lib/format.js` |
| ظل | `shadow-sm` للبطاقات؛ `shadow-md`/`shadow-lg` لما يطفو فقط (قوائم، نوافذ، بطاقة الدخول) |

- **ممنوع:** التدرجات، النص المتدرج، التوهج، الشبكات الزخرفية، الأشرطة اللونية على حافة البطاقة، `shadow-xl/2xl`، الرفع عند المرور. لم يُوجد شيء منها في هذه المراجعة.
- **التحديد** بخلفية لا بشريط جانبي. الحدود التي تحمل بنية (خط زمني، مجاميع الجداول، التبويبات، ترويسة الطباعة) مسموحة.

## 4. الحركة

فئات `index.css`، كلها قصيرة (0.2–0.35 ث) وتتوقف مع `prefers-reduced-motion` وفي الطباعة:

| الفئة | الاستخدام |
|---|---|
| `page-in` | دخول الصفحة |
| `menu-in` | القوائم |
| `backdrop-in` + `dialog-in` | النوافذ |
| `Reveal` / `.reveal` | أقسام الصفحة الرئيسية |
| view-transition | تبديل وضع الألوان |
| `.toast` + `slideUp` | الإشعار |

- **الضغط:** الزر المضغوط يصغر إلى 0.98.

## 5. المكوّنات المشتركة

| المكوّن | المكان | الاستخدام |
|---|---|---|
| `LoadError` | `components/common/` | فشل التحميل مع «إعادة المحاولة»؛ لا قوائم فارغة ولا أصفار مكانه |
| `ConfirmDialog` | `components/common/` | تأكيد إجراء يسمّيه الزر؛ `reasonLabel` للسبب؛ `children` لحقول إضافية؛ `busy`، `error` |
| `useDialog` | `components/common/` | حبس التركيز، Escape، إعادة التركيز للزر الذي فتح النافذة |
| `Reveal` | `components/common/` | ظهور الأقسام |
| `FeeSummary` | `components/common/` | ملخص الرسوم |
| `inputClass`، `smallInputClass` | `lib/format.js` | الحقول |
| `formatMoney`، `formatDate`، `formatDateTime`، `countOf`، `parseNumber`، `khartoumToday` | `lib/format.js` | المال والتاريخ والعدّ وقراءة الأرقام العربية |
| `PlanCards` | `site/` | بطاقات الباقات (الرئيسية والأسعار) |
| `ColorModeSwitch` | `components/` | مبدّل الألوان (صف واحد) |

## 6. نسخ موازية نشأت بجانب المشترك (للتوحيد لاحقاً)

| النسخة | المكان | المقابل المشترك |
|---|---|---|
| `fieldClass`، `Field` | `site/forms.jsx` | `inputClass` (يستخدم `border-gray-300`) |
| `btnPrimary`، `btnGhost` | `site/SiteLayout.jsx` | لا يوجد Button مشترك |
| `field`، `Spinner` | `portal/shared.jsx` | حلقة تركيز رمادية |
| `Card`، `Button` | `pages/dashboard/settings/ui.jsx` | — |
| `btn`، `Card` | `pages/dashboard/expenses/ui.jsx` | — |
| `Card` | `PlatformAnalytics.jsx` | — |
| `Toast`، `useToast` | `Exams.jsx` و13 صفحة أخرى بنسخ يدوية | لا Toast مشترك |
| `Modal` | `EnrollmentModals.jsx` | `useDialog` |

**الزر الأساسي** `bg-primary-700` في ConfirmDialog والإعدادات والموقع، و`bg-primary-600` في LoadError وبعض الصفحات. 700 أفضل تبايناً.

## 7. أين يخرج الكود عن النظام

الأرقام من مراجعة L4 (التفاصيل في REVIEW_REPORT.md):

- ~30 `window.confirm/prompt/alert` بدل `ConfirmDialog` (L4-004).
- 49 حقلاً بفئات يدوية بدل `inputClass`، بعضها بلا حلقة تركيز (L4-007).
- 31 زراً `rounded-lg` (L4-011).
- 13 بطاقة لا تطابق الفئة المعتمدة (L4-012).
- `backdrop-blur` في شريط حفظ صفحة المدرسة خارج وضع الزجاج (L4-013).
- `text-red-500`/`text-amber-600` لنص صغير، تحت AA (L4-016).
- مؤشرات تحميل بثلاثة أشكال بلا `role="status"` (L4-015).
