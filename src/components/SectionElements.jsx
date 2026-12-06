import { ChevronRight } from 'lucide-react';

const kstDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function kstDateKey(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  const { year, month, day } = Object.fromEntries(
    kstDate.formatToParts(new Date(value)).map(part => [part.type, part.value]),
  );
  return [year, month, day].join('-');
}

export function UpdateBadge({ date, suffix = 'Updated', meaning = '갱신일', className = '' }) {
  const session = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null;
  return <time className={`update-badge ${className}`.trim()}
    title={session ? `${meaning} ${session}` : '날짜 기록 없음'} dateTime={session || undefined}>
    {session ? `${session.slice(5).replace('-', '.')} ${suffix}` : '날짜 기록 없음'}
  </time>;
}

export function SectionAction({ href, onClick, children }) {
  const label = <>{children}<ChevronRight size={16} aria-hidden="true" /></>;
  return href ? <a className="section-action" href={href}>{label}</a>
    : <button className="section-action" type="button" onClick={onClick}>{label}</button>;
}

export function SectionFooter({ onClick, children, actions }) {
  return <footer className="section-footer">
    {actions ?? <SectionAction onClick={onClick}>{children}</SectionAction>}
  </footer>;
}

export function SectionDisclosure({ title, className = '', children }) {
  return <details className={`section-disclosure ${className}`.trim()}>
    <summary>{title}<ChevronRight size={16} aria-hidden="true" /></summary>
    {children}
  </details>;
}
