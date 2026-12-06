// Keeps a rendering bug from blanking the whole window: shows what happened, records it in the
// local log, and lets the user try again or save a problem report.
import { Component, type ReactNode } from 'react';
import { t } from '../i18n.ts';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    window.poe2auto?.logError?.(`${error.message}\n${error.stack ?? ''}\n${info.componentStack ?? ''}`);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <h2>{t('畫面出錯了', 'Something went wrong')}</h2>
        <p className="muted">{t('這個畫面遇到程式錯誤，已記錄在本機紀錄檔。可以按「重試」回到程式；一直發生的話請匯出問題報告。', 'This screen hit a bug; it was written to the local log. Click "Try again" to go back; if it keeps happening, save a problem report.')}</p>
        <pre className="faint small">{this.state.error.message}</pre>
        <div className="crash-actions">
          <button className="primary" onClick={() => this.setState({ error: undefined })}>{t('重試', 'Try again')}</button>
          <button onClick={() => location.reload()}>{t('重新載入', 'Reload')}</button>
          {window.poe2auto && <button onClick={() => void window.poe2auto!.exportReport()}>{t('匯出問題報告', 'Save problem report')}</button>}
        </div>
      </div>
    );
  }
}
