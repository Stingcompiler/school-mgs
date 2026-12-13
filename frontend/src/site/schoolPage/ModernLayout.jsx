/** Modern: a light page, the name beside the cover, a top bar with section links. */
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, MessageCircle } from 'lucide-react';
import { ContactList, GroupSchools, Logo, MessageForm, PlatformFooter, StagesList, hasContact } from './parts';

export default function ModernLayout({ page, theme, wa, facts }) {
    const contact = hasContact(page, wa);
    const links = [
        page.about && { href: '#about', label: 'عن المدرسة' },
        page.stages.length > 0 && { href: '#stages', label: 'المراحل' },
        page.highlights.length > 0 && { href: '#highlights', label: 'ما يميزنا' },
        (page.accept_messages || contact) && { href: '#contact', label: 'تواصل' },
    ].filter(Boolean);

    return (
        <>
            <header className="sticky top-0 z-30 bg-white/95 border-b border-gray-200">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                    <a href="#top" className="flex items-center gap-3 min-w-0">
                        <Logo page={page} theme={theme} className="w-10 h-10 ring-1 ring-gray-200" rounded="rounded-xl" />
                        <span className="font-extrabold text-gray-900 truncate">{page.name}</span>
                    </a>
                    <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-gray-700">
                        {links.map((l) => <a key={l.href} href={l.href} className="hover:underline underline-offset-8">{l.label}</a>)}
                    </nav>
                    {page.portal && (
                        <Link to={`/portal/${page.slug}`} className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white" style={{ background: theme.main }}>
                            <KeyRound className="w-4 h-4" aria-hidden /> بوابة أولياء الأمور
                        </Link>
                    )}
                </div>
            </header>

            <section id="top" className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-20 grid lg:grid-cols-2 gap-10 items-center">
                <div>
                    {page.admissions_open && (
                        <span className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-bold" style={{ background: theme.tint, color: theme.ink }}>
                            <span className="w-2 h-2 rounded-full" style={{ background: theme.main }} /> التسجيل مفتوح
                        </span>
                    )}
                    <h1 className="mt-4 text-4xl sm:text-5xl font-extrabold text-gray-900 leading-[1.2]">{page.name}</h1>
                    {page.tagline && <p className="mt-4 text-xl text-gray-700 leading-9">{page.tagline}</p>}
                    <div className="mt-8 flex flex-wrap gap-3">
                        {page.accept_messages && (
                            <a href="#contact" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-white font-bold shadow-sm" style={{ background: theme.main }}>
                                تواصل مع المدرسة <ArrowLeft className="w-4 h-4" aria-hidden />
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
                </div>
                <div className="relative">
                    {page.cover ? (
                        <img src={page.cover} alt="" className="w-full aspect-[4/3] object-cover rounded-3xl" />
                    ) : (
                        <div className="w-full aspect-[4/3] rounded-3xl flex items-center justify-center" style={{ background: theme.tint }}>
                            <Logo page={page} theme={theme} className="w-40 h-40 shadow-sm" rounded="rounded-3xl" />
                        </div>
                    )}
                    {page.cover && (
                        <Logo page={page} theme={theme} className="absolute -bottom-6 right-6 w-20 h-20 shadow-md ring-4 ring-white" />
                    )}
                </div>
            </section>

            {facts.length > 0 && (
                <section className="border-y border-gray-200">
                    <dl className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid gap-6 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] sm:divide-x sm:divide-x-reverse sm:divide-gray-200">
                        {facts.map(({ label, value }) => (
                            <div key={label} className="sm:px-6 first:pr-0">
                                <dt className="text-sm text-gray-600">{label}</dt>
                                <dd className="mt-1 text-2xl font-extrabold" style={{ color: theme.ink }}>{value}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
            )}

            <main className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-20">
                {page.admissions_open && page.admissions_note && (
                    <div className="rounded-2xl p-6" style={{ background: theme.tint }}>
                        <h2 className="font-extrabold text-gray-900">التسجيل مفتوح</h2>
                        <p className="mt-1 text-lg leading-8 text-gray-800">{page.admissions_note}</p>
                    </div>
                )}

                {page.about && (
                    <section id="about" className="scroll-mt-24 grid lg:grid-cols-3 gap-6">
                        <h2 className="text-3xl font-extrabold text-gray-900">عن المدرسة</h2>
                        <p className="lg:col-span-2 text-gray-700 leading-9 whitespace-pre-line text-lg">{page.about}</p>
                    </section>
                )}

                {page.highlights.length > 0 && (
                    <section id="highlights" className="scroll-mt-24">
                        <h2 className="text-3xl font-extrabold text-gray-900">ما يميزنا</h2>
                        <ol className="mt-8 grid md:grid-cols-2 gap-x-12">
                            {page.highlights.map((h, i) => (
                                <li key={i} className="flex gap-5 py-6 border-t border-gray-200">
                                    <span className="text-2xl font-extrabold tabular-nums" style={{ color: theme.main }}>{String(i + 1).padStart(2, '0')}</span>
                                    <div>
                                        <h3 className="font-bold text-gray-900 text-lg">{h.title}</h3>
                                        {h.text && <p className="mt-1 text-gray-600 leading-7">{h.text}</p>}
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </section>
                )}

                {page.stages.length > 0 && (
                    <section id="stages" className="scroll-mt-24">
                        <h2 className="text-3xl font-extrabold text-gray-900 mb-8">المراحل والصفوف</h2>
                        <StagesList page={page} theme={theme} variant="rows" />
                    </section>
                )}

                {page.group.length > 0 && (
                    <section>
                        <h2 className="text-3xl font-extrabold text-gray-900 mb-8">مدارس المجموعة</h2>
                        <GroupSchools page={page} theme={theme} />
                    </section>
                )}

                {(page.accept_messages || contact) && (
                    <section id="contact" className="scroll-mt-24 rounded-3xl p-6 sm:p-10 grid lg:grid-cols-5 gap-10" style={{ background: theme.tint }}>
                        {contact && (
                            <div className="lg:col-span-2">
                                <h2 className="text-3xl font-extrabold text-gray-900 mb-6">تواصل معنا</h2>
                                <ContactList page={page} theme={theme} wa={wa} />
                            </div>
                        )}
                        {page.accept_messages && (
                            <div className={`${contact ? 'lg:col-span-3' : 'lg:col-span-5'} bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6`}>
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
