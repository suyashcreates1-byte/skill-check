import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('SkillCheck UI Error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F4EF] text-[#181817] flex items-center justify-center px-6">
          <div className="max-w-lg w-full border border-[#D6D1C7] bg-[#FBFAF6] p-8 rounded-[3px]">
            <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#C83E2B] mb-2">
              Runtime Exception
            </p>
            <h1 className="font-display text-3xl text-[#181817] mb-3">
              Something interrupted this sheet.
            </h1>
            <p className="text-sm text-[#5C5852] leading-relaxed mb-6 break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 text-xs font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2d2c2a] transition-colors"
            >
              Reset View
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
