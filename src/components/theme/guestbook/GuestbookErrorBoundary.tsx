import { Component, type ErrorInfo, type ReactNode } from 'react';
import { IconArrowLeftBold } from '../gesture-detail/GestureIcons';

interface Props {
  children: ReactNode;
  message: string;
  buttonLabel: string;
  onReset?: () => void;
  // A way out for a view that replaced its own navigation, such as the detail page.
  backLabel?: string;
  onBack?: () => void;
}

interface State {
  failed: boolean;
}

// A rendering error in one part of the guestbook must never blank the whole island: the reader
// gets the same quiet box as a failed read, and a way to start over.
export class GuestbookErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[Guestbook] Rendering failed:', error, info.componentStack);
  }

  private reset = () => {
    this.setState({ failed: false });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="gd-empty-box" role="alert">
        {this.props.message}{' '}
        <button type="button" onClick={this.reset}>
          {this.props.buttonLabel}
        </button>
        {this.props.onBack && (
          <>
            {' '}
            <button type="button" className="gd-back-btn" onClick={this.props.onBack}>
              <IconArrowLeftBold size={15} />
              <span>{this.props.backLabel}</span>
            </button>
          </>
        )}
      </p>
    );
  }
}
