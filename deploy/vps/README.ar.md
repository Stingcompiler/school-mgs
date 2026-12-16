# النشر على الخادم (VPS)

المنصة: **سبورة المقرن** على `https://sabouramogran.stingdev.pro` (العنوان الأساسي حالياً).
ويعمل أيضاً `https://stingacademy.stingdev.pro`، ويعرض موقع أكاديمية ستينج العام في صفحته الرئيسية.
قبل إضافة سجل DNS تعمل على `https://stingacademy.51-161-178-11.sslip.io`. النطاق `sabouramogran.com` مُعدّ مسبقاً ويعمل متى اشتُري ووُجّه إلى الخادم.

## كيف يعمل النشر التلقائي

كل دمج في `main` يشغّل `.github/workflows/deploy.yml`:

1. **الاختبارات** على PostgreSQL 16. إن فشلت لا يُنشر شيء.
2. **بناء الواجهة** وتجميع `backend/` في أرشيف.
3. **الإرسال** عبر SSH إلى المستخدم `stingacademy-deploy`. مفتاحه لا يستطيع إلا تنفيذ `deploy <commit>`.
4. على الخادم ينفذ `receive-release`:
   - يفك الإصدار في `/opt/stingacademy/releases/<commit>-<الوقت>` مع بيئة Python خاصة به.
   - إن كان في الإصدار تحديثات جديدة لقاعدة البيانات، يأخذ نسخة منها أولاً في
     `/srv/backups/stingacademy/db-predeploy-*.dump` (تُحذف بعد 14 يوماً مع النسخ اليومية)،
     لأن الرجوع للإصدار السابق لا يلغي تحديث قاعدة البيانات.
   - يطبّق تحديثات قاعدة البيانات ويجمع الملفات الثابتة.
   - يحوّل `current` إلى الإصدار الجديد.
   - **يرجع تلقائياً للإصدار السابق** إذا لم يستجب `/healthz`.
   - يحتفظ بآخر 5 إصدارات.

يمكن تشغيل النشر يدوياً من GitHub: Actions → Test and deploy → Run workflow.

## الملفات على الخادم

| المسار | المحتوى |
|---|---|
| `/opt/stingacademy/env` | الإعدادات والأسرار (root:stingacademy 640) |
| `/opt/stingacademy/current` | الإصدار الحي |
| `/etc/caddy/sites.d/stingacademy.caddy` | النطاق وشهادة HTTPS |
| `/opt/stingacademy/private_media/` | مرفقات رسائل أولياء الأمور، لا يقرؤها إلا التطبيق ولا يعرضها Caddy |
| `/srv/backups/stingacademy/` | نسخة يومية (03:20 UTC، آخر 14 يوماً): قاعدة البيانات `db-*.dump`، والملفات المرفوعة `files-*.tgz` (media وprivate_media)، ونسخة مشفّرة خارج الخادم متى فُعّلت (انظر أدناه) |

## النسخة خارج الخادم

النسخة اليومية في `/srv/backups` تضيع مع الخادم إن تعطّل قرصه أو فُقد. لذلك يرسل `backup.sh` كل ليلة نسخة مشفّرة إلى تخزين عند مزوّد آخر (Backblaze B2 أو Cloudflare R2 أو أي تخزين متوافق مع S3)، متى مُلئ ملف إعداداتها.

- التشفير يتم على الخادم قبل الإرسال بأداة restic، فلا يرى مزوّد التخزين بيانات المدارس.
- المحفوظ: قاعدة البيانات ومجلدا `media` و`private_media`. تبقى آخر 14 نسخة يومية، و8 أسبوعية، و12 شهرية.
- كل أحد يقرأ الخادم عُشر البيانات المخزنة ليتأكد أنها سليمة.
- وقت آخر إرسال ناجح في `/srv/backups/stingacademy/offsite-last-ok`. فشل الإرسال يظهر في `systemctl --failed`.

### التفعيل (مرة واحدة، يقوم به صاحب الحساب)

1. أنشئ حاوية (bucket) خاصة عند مزوّد غير مزوّد الخادم، ومفتاحاً لا يصل إلا إليها.
2. على الخادم، من نسخة من المستودع:
   ```bash
   sudo ./deploy/vps/offsite.sh
   ```
   يثبّت restic ويكتب `/opt/stingacademy/offsite.env` بقيم فارغة (لا يقرؤه إلا root).
3. املأ الملف بنفسك: عنوان الحاوية، والمفتاح، وعبارة تشفير تختارها:
   ```bash
   sudo nano /opt/stingacademy/offsite.env
   ```
   **احفظ عبارة التشفير خارج الخادم** (في مدير كلمات المرور). من دونها لا تُقرأ النسخة إن فُقد الخادم.
4. شغّل السكربت مرة ثانية:
   ```bash
   sudo ./deploy/vps/offsite.sh
   ```
   يجهّز التخزين، ويرسل أول نسخة، ثم يستعيدها في قاعدة بيانات مؤقتة ويطبع عدد المدارس والملفات المستعادة. يمكن تشغيله في أي وقت لاختبار الاستعادة.

### الاستعادة على خادم جديد

```bash
sudo bash -c 'set -a; . /opt/stingacademy/offsite.env; set +a; restic snapshots; restic restore latest --target /tmp/restore'
sudo sh -c 'cat /tmp/restore/srv/backups/stingacademy/db-*.dump' | sudo -u postgres pg_restore --clean --if-exists -d stingacademy
sudo rsync -a /tmp/restore/opt/stingacademy/media /tmp/restore/opt/stingacademy/private_media /opt/stingacademy/
```

## أوامر مفيدة

```bash
sudo journalctl -u stingacademy-web -f                     # السجل
sudo systemctl restart stingacademy-web                    # إعادة التشغيل
ls -lt /opt/stingacademy/releases                          # الإصدارات
sudo ln -sfn /opt/stingacademy/releases/<الإصدار> /opt/stingacademy/current && sudo systemctl restart stingacademy-web   # رجوع يدوي
```

لتشغيل أمر Django، مثل إنشاء مدير المنصة:

```bash
sudo -u stingacademy bash -c 'set -a; . /opt/stingacademy/env; set +a; cd /opt/stingacademy/current/backend && ../venv/bin/python manage.py createsuperuser'
```

## تعديل الإعدادات

عدّل `/opt/stingacademy/env` (مثل إعدادات البريد `EMAIL_HOST` وما بعده)، ثم:

```bash
sudo systemctl restart stingacademy-web
```

## إعادة الإعداد من الصفر

السكربت `setup.sh` آمن للتشغيل مرة أخرى، ولا يغيّر الأسرار إذا كان ملف `env` موجوداً:

```bash
sudo ./setup.sh "<المفتاح العام لـ GitHub Actions>"
```
