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
        <div className="min-h-screen bg-[#08090B] text-[#F5F5F5] flex items-center justify-center px-6">
          <div className="max-w-lg w-full border border-white/[0.1] bg-[#111318] p-8 rounded-[10px]">
            <p className="font-mono text-[11px] tracking-[0.1em] uppercase text-red-400 mb-2">
              Runtime Exception
            </p>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[#F5F5F5] mb-3">
              Something interrupted this view
            </h1>
            <p className="text-sm text-[#A4A8B0] leading-relaxed mb-6 break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 text-xs font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors cursor-pointer"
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
