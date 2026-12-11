/** Campus: for schools with several stages or a group of schools. Each stage gets its own card, sister schools sit up front. */
import { Link } from 'react-router-dom';
import { CheckCircle2, KeyRound, MessageCircle } from 'lucide-react';
import { ContactList, GroupSchools, Logo, MessageForm, PlatformFooter, StagesList, hasContact } from './parts';

export default function CampusLayout({ page, theme, wa, facts }) {
    const contact = hasContact(page, wa);
    return (
        <>
            <header className="border-b border-gray-200 bg-white">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <Logo page={page} theme={theme} className="w-12 h-12 ring-1 ring-gray-200" rounded="rounded-xl" />
                        <span className="font-extrabold text-gray-900">{page.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                        {page.admissions_open && (
                            <span className="rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: theme.main }}>التسجيل مفتوح</span>
                        )}
                        {page.portal && (
                            <Link to={`/portal/${page.slug}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl ring-1 ring-gray-300 text-sm font-bold text-gray-800">
                                <KeyRound className="w-4 h-4" aria-hidden /> البوابة
                            </Link>
                        )}
                    </div>
                </div>
                {page.stages.length > 1 && (
                    <nav aria-label="المراحل" className="max-w-6xl mx-auto px-4 sm:px-6 pb-3 flex gap-2 overflow-x-auto">
                        {page.stages.map((s) => (
                            <a key={s.value} href="#stages" className="shrink-0 rounded-full px-3 py-1 text-sm font-medium" style={{ background: theme.tint, color: theme.ink }}>{s.label}</a>
                        ))}
                    </nav>
                )}
            </header>

            <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
                <div className="relative rounded-3xl overflow-hidden" style={{ background: theme.dark }}>
                    {page.cover && <img src={page.cover} alt="" className="w-full h-64 sm:h-96 object-cover opacity-60" />}
                    <div className={`${page.cover ? 'absolute inset-x-0 bottom-0' : ''} p-6 sm:p-10 text-white`}>
                        <h1 className="text-3xl sm:text-5xl font-extrabold leading-tight">{page.name}</h1>
                        {page.tagline && <p className="mt-3 text-lg text-white/90">{page.tagline}</p>}
                        <div className="mt-6 flex flex-wrap gap-3">
                            {page.accept_messages && <a href="#contact" className="px-5 py-2.5 rounded-xl bg-white font-bold" style={{ color: theme.ink }}>تواصل مع المدرسة</a>}
                            {wa && (
                                <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl ring-1 ring-white/60 font-bold">
                                    <MessageCircle className="w-5 h-5" aria-hidden /> واتساب
                                </a>
                            )}
                        </div>
                    </div>
                </div>
                {facts.length > 0 && (
                    <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm text-gray-600">
                        {facts.map((f) => <div key={f.label} className="flex gap-1.5"><dt>{f.label}:</dt><dd className="font-bold text-gray-900">{f.value}</dd></div>)}
                    </dl>
                )}
            </section>

            <main className="max-w-6xl mx-auto px-4 sm:px-6 py-14 space-y-16">
                {page.admissions_open && page.admissions_note && (
                    <p className="rounded-2xl p-5 text-gray-800 leading-8" style={{ background: theme.tint }}>{page.admissions_note}</p>
                )}

                {page.stages.length > 0 && (
                    <section id="stages" className="scroll-mt-6">
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-6">مراحلنا وصفوفها</h2>
                        <StagesList page={page} theme={theme} />
                    </section>
                )}

                {page.group.length > 0 && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-6">مدارس المجموعة</h2>
                        <GroupSchools page={page} theme={theme} />
                    </section>
                )}

                {(page.about || page.highlights.length > 0) && (
                    <section className="grid lg:grid-cols-2 gap-10">
                        {page.about && (
                            <div>
                                <h2 className="text-2xl font-extrabold text-gray-900 mb-4">عن المدرسة</h2>
                                <p className="text-gray-700 leading-9 whitespace-pre-line">{page.about}</p>
                            </div>
                        )}
                        {page.highlights.length > 0 && (
                            <div>
                                <h2 className="text-2xl font-extrabold text-gray-900 mb-4">ما يميزنا</h2>
                                <ul className="space-y-4">
                                    {page.highlights.map((h, i) => (
                                        <li key={i} className="flex gap-3">
                                            <CheckCircle2 className="w-6 h-6 shrink-0" style={{ color: theme.main }} aria-hidden />
                                            <div>
                                                <h3 className="font-bold text-gray-900">{h.title}</h3>
                                                {h.text && <p className="text-sm text-gray-600 leading-7">{h.text}</p>}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </section>
                )}

                {(page.accept_messages || contact) && (
                    <section id="contact" className="scroll-mt-6 rounded-3xl ring-1 ring-gray-200 p-6 sm:p-8 grid lg:grid-cols-5 gap-8">
                        {contact && (
                            <div className="lg:col-span-2">
                                <h2 className="text-2xl font-extrabold text-gray-900 mb-5">تواصل معنا</h2>
                                <ContactList page={page} theme={theme} wa={wa} />
                            </div>
                        )}
                        {page.accept_messages && (
                            <div className={contact ? 'lg:col-span-3' : 'lg:col-span-5'}>
                                <h3 className="text-xl font-extrabold text-gray-900 mb-5">راسل إدارة المدرسة</h3>
                                <MessageForm slug={page.slug} theme={theme} />
                            </div>
                        )}
                    </section>
                )}
            </main>
            <PlatformFooter />
        </>
    );
}
