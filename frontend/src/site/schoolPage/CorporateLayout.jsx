/** Corporate: a dark bar with section links, the school's figures in a band, stages as rows. Suits large schools. */
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, MessageCircle } from 'lucide-react';
import { ContactList, GroupSchools, Logo, MessageForm, PlatformFooter, StagesList, countWord, hasContact } from './parts';
import { LOCALE } from '../../lib/format';

function Title({ kicker, children, theme }) {
    return (
        <div className="mb-8">
            <p className="text-sm font-bold" style={{ color: theme.ink }}>{kicker}</p>
            <h2 className="mt-1 text-3xl font-extrabold text-gray-900">{children}</h2>
        </div>
    );
}

export default function CorporateLayout({ page, theme, wa }) {
    const contact = hasContact(page, wa);
    const grades = page.stages.reduce((n, s) => n + s.grades.length, 0);
    // Only figures the school entered or set up in the dashboard.
    const figures = [
        page.founded_year && { label: 'سنة التأسيس', value: page.founded_year },
        page.students > 0 && { label: 'طالب وطالبة', value: page.students.toLocaleString(LOCALE) },
        page.stages.length > 0 && { label: countWord(page.stages.length, ['مرحلة دراسية', 'مرحلتان', 'مراحل دراسية', 'مرحلة دراسية']), value: page.stages.length.toLocaleString(LOCALE) },
        grades > 0 && { label: countWord(grades, ['صف دراسي', 'صفّان', 'صفوف دراسية', 'صفاً دراسياً']), value: grades.toLocaleString(LOCALE) },
        page.plan && { label: 'الباقة', value: page.plan },
        page.group.length > 0 && { label: 'مدارس أخرى في المجموعة', value: page.group.length.toLocaleString(LOCALE) },
    ].filter(Boolean);
    const links = [
        page.about && { href: '#about', label: 'عن المدرسة' },
        page.stages.length > 0 && { href: '#stages', label: 'المراحل والصفوف' },
        page.highlights.length > 0 && { href: '#highlights', label: 'ما يميزنا' },
        page.group.length > 0 && { href: '#group', label: 'المجموعة' },
        (page.accept_messages || contact) && { href: '#contact', label: 'تواصل' },
    ].filter(Boolean);

    return (
        <>
            <header className="sticky top-0 z-30 text-white" style={{ background: theme.dark }}>
                <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                    <a href="#top" className="flex items-center gap-3 min-w-0">
                        <Logo page={page} theme={theme} className="w-10 h-10" rounded="rounded-lg" />
                        <span className="font-extrabold truncate">{page.name}</span>
                    </a>
                    <nav className="hidden lg:flex items-center gap-6 text-sm text-white/85">
                        {links.map((l) => <a key={l.href} href={l.href} className="hover:text-white">{l.label}</a>)}
                    </nav>
                    {page.portal && (
                        <Link to={`/portal/${page.slug}`} className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-sm font-bold" style={{ color: theme.ink }}>
                            <KeyRound className="w-4 h-4" aria-hidden /> بوابة أولياء الأمور
                        </Link>
                    )}
                </div>
            </header>

            <section id="top" className="max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-10 grid lg:grid-cols-[1.3fr_1fr] gap-10 items-end">
                <div>
                    {page.admissions_open && <p className="text-sm font-bold" style={{ color: theme.ink }}>التسجيل مفتوح للعام الجديد</p>}
                    <h1 className="mt-3 text-4xl sm:text-5xl font-extrabold text-gray-900 leading-[1.2]">{page.name}</h1>
                    {page.tagline && <p className="mt-4 text-xl text-gray-700 leading-9">{page.tagline}</p>}
                </div>
                <div className="flex flex-wrap gap-3 lg:justify-end">
                    {page.accept_messages && (
                        <a href="#contact" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-white font-bold" style={{ background: theme.main }}>
                            تواصل مع الإدارة <ArrowLeft className="w-4 h-4" aria-hidden />
                        </a>
                    )}
                    {wa && (
                        <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 ring-gray-300 font-bold text-gray-800 hover:bg-gray-50">
                            <MessageCircle className="w-5 h-5" aria-hidden /> واتساب
                        </a>
                    )}
                    {page.portal && (
                        <Link to={`/portal/${page.slug}`} className="sm:hidden inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 ring-gray-300 font-bold text-gray-800">
                            <KeyRound className="w-5 h-5" aria-hidden /> بوابة أولياء الأمور
                        </Link>
                    )}
                </div>
            </section>

            {page.cover && (
                <div className="max-w-6xl mx-auto px-4 sm:px-6">
                    <img src={page.cover} alt="" className="w-full h-56 sm:h-80 object-cover rounded-2xl" />
                </div>
            )}

            {figures.length > 0 && (
                <section className="mt-10 text-white" style={{ background: theme.dark }}>
                    <dl className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-6">
                        {figures.map((f) => (
                            <div key={f.label}>
                                <dd className="text-3xl font-extrabold">{f.value}</dd>
                                <dt className="mt-1 text-sm text-white/80">{f.label}</dt>
                            </div>
                        ))}
                    </dl>
                </section>
            )}

            <main className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-20">
                {page.admissions_open && page.admissions_note && (
                    <p className="rounded-2xl p-6 text-lg leading-8 text-gray-800" style={{ background: theme.tint }}>{page.admissions_note}</p>
                )}

                {page.about && (
                    <section id="about" className="scroll-mt-24 grid lg:grid-cols-3 gap-6">
                        <Title kicker="من نحن" theme={theme}>عن المدرسة</Title>
                        <p className="lg:col-span-2 text-gray-700 leading-9 whitespace-pre-line text-lg">{page.about}</p>
                    </section>
                )}

                {page.stages.length > 0 && (
                    <section id="stages" className="scroll-mt-24">
                        <Title kicker="البرامج الدراسية" theme={theme}>المراحل والصفوف</Title>
                        <StagesList page={page} theme={theme} variant="rows" />
                    </section>
                )}

                {page.highlights.length > 0 && (
                    <section id="highlights" className="scroll-mt-24">
                        <Title kicker="لماذا نحن" theme={theme}>ما يميزنا</Title>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
                            {page.highlights.map((h, i) => (
                                <div key={i} className="border-t border-gray-300 pt-4">
                                    <h3 className="font-bold text-gray-900 text-lg">{h.title}</h3>
                                    {h.text && <p className="mt-2 text-gray-600 leading-7">{h.text}</p>}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {page.group.length > 0 && (
                    <section id="group" className="scroll-mt-24">
                        <Title kicker="المجموعة" theme={theme}>مدارس المجموعة</Title>
                        <GroupSchools page={page} theme={theme} />
                    </section>
                )}

                {(page.accept_messages || contact) && (
                    <section id="contact" className="scroll-mt-24 grid lg:grid-cols-5 gap-10">
                        {contact && (
                            <div className="lg:col-span-2">
                                <Title kicker="التواصل" theme={theme}>بيانات الإدارة</Title>
                                <ContactList page={page} theme={theme} wa={wa} />
                            </div>
                        )}
                        {page.accept_messages && (
                            <div className={`${contact ? 'lg:col-span-3' : 'lg:col-span-5'} rounded-2xl ring-1 ring-gray-200 shadow-sm p-6`}>
                                <h3 className="text-xl font-extrabold text-gray-900 mb-5">راسل إدارة المدرسة</h3>
                                <MessageForm slug={page.slug} theme={theme} />
                            </div>
                        )}
                    </section>
                )}
            </main>
            <div className="text-white" style={{ background: theme.dark }}><PlatformFooter className="text-white/85" /></div>
        </>
    );
}
