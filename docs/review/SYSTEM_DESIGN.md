# تصميم النظام كما هو

وصف لبنية سبورة المقرن الحالية (لا إعادة تصميم)، ثم نقاط ضعفها مرتبة بالأهمية. المعرّفات بين قوسين تشير إلى REVIEW_REPORT.md.

## 1. المكوّنات

```mermaid
flowchart LR
    subgraph Browser["المتصفح"]
        Site["الموقع العام\n/ ، /pricing ، /s/:slug"]
        Dash["لوحة المدرسة\n/dashboard/*"]
        Portal["بوابة أولياء الأمور\n/portal/:slug/*"]
        AppSW["app-sw.js\nواجهة التطبيق دون اتصال"]
        PortalSW["portal-sw.js\nالإشعارات"]
        Offline["lib/offline.js\nنسخة القراءات + طابور الدرجات"]
    end

    subgraph VPS["الخادم (VPS)"]
        Caddy["Caddy\nTLS، ضغط، /media"]
        Gunicorn["gunicorn\nعاملان، مهلة 60 ث"]
        Django["Django 5.2 LTS + DRF\nتطبيق school"]
        WN["WhiteNoise\n/static من frontend_build"]
        PG[("PostgreSQL 16")]
        Media[("media\nشعارات وأغلفة")]
        Private[("private_media\nمرفقات الرسائل")]
        Backup["backup.timer 03:20\npg_dump + media"]
    end

    SMTP["SMTP"]
    Push["Web Push"]
    GH["GitHub Actions\nاختبار ثم نشر"]

    Site & Dash & Portal --> Caddy
    Dash --- Offline
    Dash --- AppSW
    Portal --- PortalSW
    Caddy -->|/media| Media
    Caddy --> Gunicorn --> Django
    Django --> WN
    Django --> PG
    Django --> Private
    Django -->|داخل الطلب| SMTP
    Django -->|داخل الطلب on_commit| Push
    GH -->|ssh deploy sha| VPS
    Backup --> PG
```

## 2. نموذج البيانات (مختصر)

```mermaid
erDiagram
    School ||--o{ StaffProfile : "موظفون"
    School ||--o{ SchoolOwnership : "مالكون"
    School ||--|| Subscription : "اشتراك"
    Subscription }o--|| Plan : "باقة"
    School ||--o{ AcademicYear : ""
    School ||--o{ Stage : ""
    Stage ||--o{ GradeLevel : ""
    School ||--o{ Student : ""
    Student ||--o{ Enrollment : "قيد لكل عام"
    AcademicYear ||--o{ Enrollment : ""
    GradeLevel ||--o{ Enrollment : ""
    AcademicYear ||--o{ FeePlan : ""
    FeePlan ||--o{ FeePlanItem : ""
    Enrollment ||--o{ Charge : "مطالبات"
    Enrollment ||--o{ Payment : "دفعات"
    Payment ||--o{ PaymentAllocation : "توزيع"
    Charge ||--o{ PaymentAllocation : ""
    Payment ||--|| Receipt : "إيصال"
    AcademicYear ||--o{ Exam : ""
    Exam ||--o{ ExamSubject : ""
    ExamSubject ||--o{ Score : ""
    Enrollment ||--o{ Score : ""
    School ||--o{ Employee : ""
    Employee ||--o{ SalaryAdvance : ""
    School ||--o{ PayrollRun : ""
    PayrollRun ||--o{ PayrollLine : ""
    School ||--o{ PortalAccount : ""
    PortalAccount ||--o{ Conversation : ""
    Conversation ||--o{ ConversationMessage : ""
```

كل نموذج يخص مدرسة يرث `SchoolOwned` أو يعرّف `SCHOOL_PATH`؛ المدير `SchoolScopedManager` يصفّي بالمدرسة الحالية (ويُرجع كل المدارس إن لم تُحدد).

## 3. التدفقات الرئيسية

### دخول الموظف وتجديد الجلسة

```mermaid
sequenceDiagram
    participant B as المتصفح
    participant A as /api/auth
    participant P as RolePermission
    B->>A: POST login (اسم/بريد + كلمة مرور)
    A->>A: login_guard (عداد الفشل في القاعدة)
    alt خطوتان (المشغّل)
        A-->>B: otp_required + ticket
        B->>A: POST login/otp
    end
    A-->>B: كوكيز access (60 د) + refresh (7 أيام) HttpOnly
    B->>P: طلب API + X-School/X-Stage
    P->>P: الدور، المدرسة، المراحل، القراءة فقط عند الانتهاء
    B->>A: 401 ← POST refresh (مرة لكل الطلبات المتوازية)
    alt 4xx
        A-->>B: انتهت الجلسة ← مسح النسخة المحفوظة (L1-004)
    else 5xx
        A-->>B: الخادم غير متاح ← تبقى الجلسة والنسخة
    end
```

### الدفعة ← التوزيع ← الإيصال

```mermaid
sequenceDiagram
    participant C as الكاشير
    participant V as PaymentViewSet.create
    participant S as services.record_payment (atomic)
    participant DB as PostgreSQL
    C->>V: POST /api/payments/
    V->>S: enrollment, amount, method, reference
    S->>DB: SELECT … FOR UPDATE (القيد)
    S->>DB: فحص المرجع المكرر (غير النقد)
    S->>DB: المطالبات المستحقة مرتبة
    S->>DB: INSERT Payment + PaymentAllocation…
    S->>DB: SELECT … FOR UPDATE (المدرسة) ← رقم الإيصال = الأكبر + 1
    S->>DB: INSERT Receipt (لقطة المدفوع والمتبقي)
    S->>DB: تسليم الزي والكتب إن سُدد القسط 1
    S-->>V: COMMIT (أو لا شيء)
    V-->>C: 201 payment + receipt
```

قبل L1-001 كانت كل الخطوات تجري دون transaction، فرفض PostgreSQL أول `FOR UPDATE`.

### دورة الامتحان

```mermaid
stateDiagram-v2
    [*] --> رصد: إنشاء (نسخ مواد الصف)
    رصد --> مسلّم: تسليم (لا درجات ناقصة)
    مسلّم --> رصد: إرجاع (سبب)
    مسلّم --> معتمد: اعتماد
    معتمد --> منشور: نشر
    معتمد --> رصد: إعادة فتح (سبب)
    منشور --> رصد: إعادة فتح (سبب)
```

### تفعيل حساب البوابة

```mermaid
sequenceDiagram
    participant O as موظف المدرسة
    participant F as ولي الأمر
    participant P as /api/portal
    O->>P: إصدار رمز (6 أرقام، 7 أيام، يُخزَّن مُجزّأً)
    O-->>F: الرمز (يدوياً)
    F->>P: activate (المدرسة، الهاتف، الرمز، كلمة مرور)
    P->>P: مقارنة ثابتة الزمن، validate_password
    P->>P: token_version += 1، حذف اشتراكات الإشعارات
    P-->>F: كوكيز portal_access (1 س) + portal_refresh (30 يوماً) على /api/portal/
```

### النشر

```mermaid
flowchart TD
    Push["git push main"] --> Test["test: PostgreSQL 16\nmakemigrations --check\nmanage.py test school"]
    Test --> Build["deploy: npm ci + vite build\ntar backend"]
    Build --> SSH["ssh deploy sha"]
    SSH --> Unpack["releases/sha-ts\nvenv + pip -c constraints"]
    Unpack --> Check["check --deploy"]
    Check --> Migrate["migrate\n(بلا نسخة احتياطية قبلها)"]
    Migrate --> Static["collectstatic"]
    Static --> Swap["تبديل current + systemctl restart"]
    Swap --> Health{"/healthz\n15 × 2 ث"}
    Health -->|سليم| Keep["الإبقاء على 5 إصدارات"]
    Health -->|فشل| Rollback["إعادة الرابط فقط\n(الـ migrations لا تُعكس)"]
```

### العمل دون اتصال

- **القراءة:** كل GET ناجح يُحفظ في Cache Storage بمفتاح المدرسة والمرحلة. عند انقطاع الشبكة أو 502–504 تُعرض النسخة مع عمرها في الشريط.
- **الكتابة:** درجات الامتحان فقط تدخل الطابور (`localStorage`)، وتُرسل عند عودة الاتصال وكل 60 ثانية. أي كتابة أخرى تُرفض برسالة «أعد المحاولة عند الاتصال».
- **الخروج أو انتهاء الجلسة** يمسح النسخة.

## 4. نقاط الضعف (الأهم أولاً)

| # | نقطة الضعف | الأثر | المرجع | الحالة |
|---|---|---|---|---|
| 1 | الدفعة لم تكن داخل transaction | كل دفعة تفشل في الإنتاج | L1-001 | أُصلح ونُشر |
| 2 | أخطاء 500 لا تُسجَّل في أي مكان | الأعطال تمر دون أن يُلاحظها أحد | L2-001 | أُصلح |
| 3 | الدفعة ليست idempotent | إعادة المحاولة بعد 504 تسجّل الدفعة النقدية مرتين | L2-002 | نُفِّذ P-01 (2026-12-22) |
| 4 | النشر يُشغّل الـ migrations بلا نسخة احتياطية والتراجع لا يعكسها | migration خاطئة = فقدان حتى 24 ساعة من الدفعات | L2-004 | مقترح P-02 |
| 5 | النسخ خارج الخادم اختياري وبلا تنبيه | نسخ على الخادم نفسه فقط | L2-005 | مقترح P-03 |
| 6 | Django 4.2 بلا دعم أمني | لا ترقيعات أمنية | L6-003 | نُفِّذ P-04 (2026-12-22) |
| 7 | CI يعمل على `main` فقط | الفرع يُختبر أول مرة وهو في طريقه للإنتاج | L6-004 | مقترح P-24 |
| 8 | لا مهام خلفية، وعاملان فقط | طلب بطيء (بريد، ترفيع العام) يحجز نصف السعة | L2-003 | مقترح P-12 |
| 9 | الترقيم اختياري و N+1 في القيود والرسائل والدرجات | بطء يكبر مع عدد الطلاب | L5-002…L5-010 | جزئياً (L5-001) |
| 10 | حدود المعدّل في ذاكرة كل عامل | حماية الاستعادة والتفعيل أضعف مما تبدو | L1-010 | مقترح P-08 |
| 11 | جلسات الموظفين لا تُلغى بتغيير كلمة المرور | رمز مسروق يعمل 7 أيام | L1-007 | قرار D-09 |
| 12 | منطق العمل موزّع بين views وserializers | «المتبقي» محسوب في خمسة أماكن | L2-006 | مقترح P-13 |
| 13 | الواجهة حزمة واحدة 725 kB | زائر الموقع وولي الأمر يحمّلان لوحة المدرسة كلها | L5-005 | مقترح P-23 |
