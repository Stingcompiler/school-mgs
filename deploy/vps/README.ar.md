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
| `/srv/backups/stingacademy/` | نسخة يومية (03:20 UTC، آخر 14 يوماً): قاعدة البيانات `db-*.dump`، والملفات المرفوعة `files-*.tgz` (media وprivate_media) |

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
