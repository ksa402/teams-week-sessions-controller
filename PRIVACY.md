# Privacy Policy | سياسة الخصوصية

**Effective Date:** September 20, 2026  
**Last Updated:** September 20, 2026  
**Extension Name:** Teams Week Sessions Controller (تحكم حصص الأسبوع - مايكروسوفت تيمز)

---

## English

### 1. Introduction
This Privacy Policy outlines how the **Teams Week Sessions Controller** ("we", "our", or "the extension") handles user information and data. We are committed to maintaining the highest standards of privacy, security, and transparency.

### 2. Zero Data Collection
**Teams Week Sessions Controller does not collect, track, transmit, or store any personal data.**
Specifically:
- We do **NOT** collect personal identification information (such as your name, email address, school/institution, or Microsoft credentials).
- We do **NOT** collect or log meeting titles, attendee lists, chat logs, video feeds, or calendar content.
- We do **NOT** use tracking cookies, analytics SDKs, telemetry, or third-party advertising scripts.
- We do **NOT** transmit any information to external servers or cloud services.

### 3. Local Storage Usage
The extension utilizes Chrome's local storage API (`chrome.storage.local` / `chrome.storage.sync`) solely for the purpose of remembering user preferences within the browser:
- `disableMic` (boolean: true/false)
- `disableCamera` (boolean: true/false)
- `disableChat` (boolean: true/false)
- `disableReactions` (boolean: true/false)

This configuration data never leaves your device and can be cleared at any time by removing the extension or clearing browser storage.

### 4. Permissions & Justification
- **`storage`**: Used exclusively to persist toggle preferences across browser sessions.
- **`activeTab`**: Used to communicate with the active tab when interacting with the extension popup.
- **Host Permissions (`https://teams.cloud.microsoft/*`, `https://outlook.office.com/*`)**: Required solely to inject the automation script onto Microsoft Teams and Outlook calendar web interfaces to perform user-initiated batch configuration.

### 5. Compliance with Google Chrome Web Store Policies
This extension strictly complies with the **Google Chrome Web Store Developer Program Policies**, including the Single Purpose Policy and Limited Use Requirements.

### 6. Contact & Support
If you have any questions or feedback regarding this Privacy Policy or the extension, please submit an issue on our official repository.

---

## العربية (Arabic)

### 1. مقدمة
توضح سياسة الخصوصية هذه كيفية تعامل إضافة **"تحكم حصص الأسبوع - مايكروسوفت تيمز"** مع بيانات ومعلومات المستخدمين. نحن ملتزمون بأعلى معايير الخصوصية والأمان وحماية البيانات.

### 2. عدم جمع البيانات نهائياً (Zero Data Collection)
**الإضافة لا تقوم بجمع، تتبع، نقل، أو تخزين أي بيانات شخصية على الإطلاق.**
وتحديداً:
- **لا نقوم** بجمع أو معرفة أي بيانات شخصية (مثل الاسم، البريد الإلكتروني، اسم المدرسة أو المؤسسة، أو بيانات تسجيل الدخول).
- **لا نقوم** بالاطلاع على أو تسجيل عناوين الحصص، أو أسماء الطلاب والمشاركين، أو نصوص المحادثات، أو البث الصوتي والمرئي.
- **لا نستخدم** أي ملفات تعريف ارتباط للتعقب (Cookies)، أو أدوات تحليلات (Analytics)، أو منصات إعلانية تابعة لأي طرف ثالث.
- **لا نقوم** بإرسال أي معلومات أو اتصالات إلى خوادم خارجية إطلاقاً.

### 3. استخدام التخزين المحلي (Local Storage)
تستخدم الإضافة واجهة التخزين المدمجة بالمتصفح (`chrome.storage`) لغرض وحيد فقط، وهو حفظ تفضيلات المعلم المختارة محلياً على جهازه:
- خيار كتم المايكروفون (مفعّل/معطّل)
- خيار إيقاف الكاميرا (مفعّل/معطّل)
- خيار إيقاف الدردشة (مفعّل/معطّل)
- خيار إيقاف التفاعلات (مفعّل/معطّل)

هذه التفضيلات تبقى داخل متصفحك فقط ولا تغادره، ويمكن حذفها في أي وقت بإزالة الإضافة أو مسح بيانات المتصفح.

### 4. مبررات الصلاحيات المطلوبة
- **صلاحية `storage`**: لحفظ اختيارات المعلم للخيارات الأربعة محلياً للرجوع إليها مستقبلاً.
- **صلاحية `activeTab`**: للتواصل السريع بين النافذة المنبثقة وتبويب التقويم المفتوح حالياً.
- **صلاحية الوصول لصفحات تيمز وأوتلوك**: ضرورية لتشغيل سكريبت الأتمتة داخل واجهة التقويم للتعرف على الحصص وضبط الخيارات نيابة عن المعلم وبأمره المباشر.

### 5. الامتثال لسياسات جوجل لمتجر كروم
تلتزم الإضافة التزاماً تاماً بكافة سياسات برنامج مطوري متجر كروم الإلكتروني (Chrome Web Store Developer Program Policies).
