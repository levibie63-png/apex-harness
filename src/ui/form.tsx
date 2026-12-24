import type { ReactNode } from 'react';
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="field"><span>{label}{hint && <small>{hint}</small>}</span>{children}</label>;
export const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <div className="line"><span>{label}{hint && <small>{hint}</small>}</span>{children}</div>;
