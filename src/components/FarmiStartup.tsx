type StartupStage = 'session' | 'data';

const messages = {
  session: { title: 'Comprobando sesión segura', detail: 'Verificando tu acceso a Farmi.' },
  data: { title: 'Cargando datos seguros', detail: 'Preparando tu espacio de trabajo.' },
} as const;

/** Only shown for actual initial work. No elapsed-time progress or delay. */
export function FarmiStartup({stage, theme}: {stage: StartupStage; theme?: 'light'|'dark'}) {
  const {title, detail} = messages[stage];
  return <main className="farmi-startup" data-startup-stage={stage} data-startup-theme={theme}>
    <div className="farmi-startup-panel">
      <div className="farmi-startup-brand" aria-label="Farmi">
        <div className="farmi-startup-wordmark" aria-hidden="true">Farmi<span>.</span></div>
        <span className="farmi-startup-caption">SISTEMA DE GESTIÓN</span>
      </div>
      <div className="farmi-startup-status" role="status" aria-label={title} aria-busy="true">
        <div className="farmi-startup-track" aria-hidden="true"><span/></div>
        <strong className="farmi-startup-title">{title}</strong>
        <p className="farmi-startup-description">{detail}</p>
      </div>
    </div>
  </main>;
}
