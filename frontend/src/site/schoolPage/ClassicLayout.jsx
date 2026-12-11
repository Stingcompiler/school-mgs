/** Classic: the school's colour behind the name and cover, facts as cards. */
import { Link } from 'react-router-dom';
import { CheckCircle2, KeyRound, MessageCircle, Sparkles } from 'lucide-react';
import { PLATFORM_NAME } from '../../lib/brand';
import { ContactList, GroupSchools, Logo, MessageForm, PlatformFooter, StagesList, hasContact } from './parts';

const FACT_COLUMNS = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' };

export default function ClassicLayout({ page, theme, wa, facts }) {
    const contact = hasContact(page, wa);
    return (
        <>
            <header className="relative overflow-hidden text-white" style={{ background: `linear-gradient(135deg, ${theme.dark}, ${theme.main})` }}>
                {page.cover && <img src={page.cover} alt="" className="absolute inset-0 w-full h-full object-cover opacity-30" />}
                <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${theme.dark}ee, ${theme.dark}55)` }} />
                <div className="relative max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-16">
                    <div className="flex items-center justify-between text-sm text-white/80">
                        <Link to="/schools" className="hover:text-white">← مدارس {PLATFORM_NAME}</Link>
                        {page.admissions_open && <span className="rounded-full bg-white/15 px-3 py-1 font-bold text-white">التسجيل مفتوح</span>}
                    </div>
                    <div className="mt-14 flex flex-col sm:flex-row sm:items-end gap-6">
                        <Logo page={page} theme={theme} className="w-28 h-28 shadow-lg ring-4 ring-white/30" />
                        <div>
                            <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight">{page.name}</h1>
                            {page.tagline && <p className="mt-2 text-lg text-white/85">{page.tagline}</p>}
                        </div>
                    </div>
                    <div className="mt-8 flex flex-wrap gap-3">
                        {page.accept_messages && (
                            <a href="#contact" className="px-6 py-3 rounded-xl bg-white font-bold shadow-sm" style={{ color: theme.ink }}>تواصل مع المدرسة</a>
                        )}
                        {wa && (
                            <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 ring-white/50 font-bold hover:bg-white/10">
                                <MessageCircle className="w-5 h-5" /> واتساب
                            </a>
                        )}
                        {page.portal && (
                            <Link to={`/portal/${page.slug}`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 ring-white/50 font-bold hover:bg-white/10">
                                <KeyRound className="w-5 h-5" /> بوابة أولياء الأمور
                            </Link>
                        )}
                    </div>
                </div>
            </header>

            {facts.length > 0 && (
                <section className="max-w-5xl mx-auto px-4 sm:px-6 -mt-8 relative">
                    <div className={`grid gap-4 ${FACT_COLUMNS[facts.length] || ''}`}>
                        {facts.map(({ icon: Icon, label, value }) => (
                            <div key={label} className="bg-white rounded-2xl shadow-sm ring-1 ring-gray-200 p-5 flex items-center gap-4">
                                <span className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: theme.tint, color: theme.main }}>
                                    <Icon className="w-6 h-6" />
                                </span>
                                <div>
                                    <p className="text-xs text-gray-600">{label}</p>
                                    <p className="font-extrabold text-gray-900">{value}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            <main className="max-w-5xl mx-auto px-4 sm:px-6 py-14 space-y-14">
                {page.admissions_open && page.admissions_note && (
                    <div className="rounded-2xl p-6 flex gap-4" style={{ background: theme.tint }}>
                        <Sparkles className="w-7 h-7 shrink-0" style={{ color: theme.main }} />
                        <div>
                            <h2 className="font-extrabold text-gray-900">التسجيل مفتوح</h2>
                            <p className="mt-1 text-gray-700 leading-7">{page.admissions_note}</p>
                        </div>
                    </div>
                )}

                {page.about && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-4">عن المدرسة</h2>
                        <p className="text-gray-700 leading-9 whitespace-pre-line text-lg">{page.about}</p>
                    </section>
                )}

                {page.highlights.length > 0 && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-6">ما يميزنا</h2>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {page.highlights.map((h, i) => (
                                <div key={i} className="rounded-2xl ring-1 ring-gray-200 p-5">
                                    <CheckCircle2 className="w-6 h-6" style={{ color: theme.main }} />
                                    <h3 className="mt-3 font-bold text-gray-900">{h.title}</h3>
                                    {h.text && <p className="mt-1 text-sm text-gray-600 leading-7">{h.text}</p>}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {page.stages.length > 0 && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-6">المراحل والصفوف</h2>
                        <StagesList page={page} theme={theme} />
                    </section>
                )}

                {page.group.length > 0 && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-6">مدارس المجموعة</h2>
                        <GroupSchools page={page} theme={theme} />
                    </section>
                )}

                {(page.accept_messages || contact) && (
                    <section id="contact" className="scroll-mt-6 grid lg:grid-cols-5 gap-8">
                        {contact && (
                            <div className="lg:col-span-2 space-y-4">
                                <h2 className="text-2xl font-extrabold text-gray-900">بيانات التواصل</h2>
                                <ContactList page={page} theme={theme} wa={wa} />
                            </div>
                        )}
                        {page.accept_messages && (
                            <div className={`${contact ? 'lg:col-span-3' : 'lg:col-span-5'} rounded-2xl ring-1 ring-gray-200 shadow-sm p-6`}>
                                <h2 className="text-xl font-extrabold text-gray-900 mb-5">راسل إدارة المدرسة</h2>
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
