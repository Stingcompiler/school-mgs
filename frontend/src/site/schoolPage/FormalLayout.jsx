/** Formal: a contact strip, the crest and name centred between double rules, like a school letterhead. */
import { Link } from 'react-router-dom';
import { Check, KeyRound, Mail, MessageCircle, Phone } from 'lucide-react';
import { ContactList, GroupSchools, Logo, MessageForm, PlatformFooter, StagesList, hasContact } from './parts';

function Heading({ children, theme }) {
    return (
        <div className="flex items-center gap-4 mb-8">
            <span className="flex-1 h-px" style={{ background: theme.main }} />
            <h2 className="text-2xl font-extrabold text-gray-900 text-center">{children}</h2>
            <span className="flex-1 h-px" style={{ background: theme.main }} />
        </div>
    );
}

export default function FormalLayout({ page, theme, wa, facts }) {
    const contact = hasContact(page, wa);
    return (
        <>
            <div className="text-white text-sm" style={{ background: theme.dark }}>
                <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                        {page.phone && <a href={`tel:${page.phone}`} className="inline-flex items-center gap-1.5 hover:underline"><Phone className="w-4 h-4" aria-hidden /> <span dir="ltr">{page.phone}</span></a>}
                        {page.email && <a href={`mailto:${page.email}`} className="inline-flex items-center gap-1.5 hover:underline"><Mail className="w-4 h-4" aria-hidden /> <span dir="ltr">{page.email}</span></a>}
                    </div>
                    {page.portal && (
                        <Link to={`/portal/${page.slug}`} className="inline-flex items-center gap-1.5 font-bold hover:underline">
                            <KeyRound className="w-4 h-4" aria-hidden /> بوابة أولياء الأمور
                        </Link>
                    )}
                </div>
            </div>

            <header className="relative">
                {page.cover && (
                    <div className="h-48 sm:h-64 overflow-hidden">
                        <img src={page.cover} alt="" className="w-full h-full object-cover" />
                    </div>
                )}
                <div className={`max-w-3xl mx-auto px-4 sm:px-6 text-center ${page.cover ? '-mt-16' : 'pt-14'} relative`}>
                    <Logo page={page} theme={theme} className="w-32 h-32 mx-auto shadow-md ring-4 ring-white" rounded="rounded-full" />
                    <h1 className="mt-6 text-3xl sm:text-4xl font-extrabold text-gray-900 leading-tight">{page.name}</h1>
                    <div className="mt-5 mx-auto w-40 space-y-1" aria-hidden>
                        <div className="h-0.5" style={{ background: theme.main }} />
                        <div className="h-px" style={{ background: theme.main }} />
                    </div>
                    {page.tagline && <p className="mt-5 text-lg text-gray-700 leading-8">{page.tagline}</p>}
                    {facts.length > 0 && (
                        <p className="mt-4 text-sm text-gray-600">
                            {facts.map((f) => `${f.label}: ${f.value}`).join('  ·  ')}
                        </p>
                    )}
                    <div className="mt-8 flex flex-wrap justify-center gap-3">
                        {page.accept_messages && (
                            <a href="#contact" className="px-6 py-3 rounded-xl text-white font-bold shadow-sm" style={{ background: theme.dark }}>تواصل مع المدرسة</a>
                        )}
                        {wa && (
                            <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 font-bold" style={{ color: theme.ink, '--tw-ring-color': theme.main }}>
                                <MessageCircle className="w-5 h-5" aria-hidden /> واتساب
                            </a>
                        )}
                    </div>
                </div>
            </header>

            <main className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-16">
                {page.admissions_open && (
                    <div className="rounded-2xl border-2 border-double p-6 text-center" style={{ borderColor: theme.main }}>
                        <h2 className="font-extrabold text-xl" style={{ color: theme.ink }}>التسجيل مفتوح</h2>
                        {page.admissions_note && <p className="mt-2 text-gray-700 leading-8">{page.admissions_note}</p>}
                    </div>
                )}

                {page.about && (
                    <section>
                        <Heading theme={theme}>عن المدرسة</Heading>
                        <p className="text-gray-700 leading-9 whitespace-pre-line text-lg text-center">{page.about}</p>
                    </section>
                )}

                {page.highlights.length > 0 && (
                    <section>
                        <Heading theme={theme}>ما يميزنا</Heading>
                        <ul className="grid sm:grid-cols-2 gap-4">
                            {page.highlights.map((h, i) => (
                                <li key={i} className="flex gap-3 rounded-xl border border-gray-200 p-5">
                                    <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-white" style={{ background: theme.main }}>
                                        <Check className="w-4 h-4" aria-hidden />
                                    </span>
                                    <div>
                                        <h3 className="font-bold text-gray-900">{h.title}</h3>
                                        {h.text && <p className="mt-1 text-sm text-gray-600 leading-7">{h.text}</p>}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {page.stages.length > 0 && (
                    <section>
                        <Heading theme={theme}>المراحل والصفوف</Heading>
                        <StagesList page={page} theme={theme} />
                    </section>
                )}

                {page.group.length > 0 && (
                    <section>
                        <Heading theme={theme}>مدارس المجموعة</Heading>
                        <GroupSchools page={page} theme={theme} />
                    </section>
                )}

                {(page.accept_messages || contact) && (
                    <section id="contact" className="scroll-mt-6">
                        <Heading theme={theme}>التواصل</Heading>
                        <div className="grid lg:grid-cols-5 gap-8">
                            {contact && <div className="lg:col-span-2"><ContactList page={page} theme={theme} wa={wa} /></div>}
                            {page.accept_messages && (
                                <div className={`${contact ? 'lg:col-span-3' : 'lg:col-span-5'} rounded-2xl ring-1 ring-gray-200 p-6`}>
                                    <MessageForm slug={page.slug} theme={theme} />
                                </div>
                            )}
                        </div>
                    </section>
                )}
            </main>
            <div style={{ background: theme.dark }}><PlatformFooter className="text-white/85" /></div>
        </>
    );
}
