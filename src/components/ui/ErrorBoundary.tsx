import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';
import { Card } from './Card';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Đã xảy ra lỗi ngoài ý muốn.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] text-[#262626] flex items-center justify-center p-6">
          <Card padding="lg" className="max-w-lg w-full space-y-5">
            <div className="w-11 h-11 rounded-xl bg-[#FAF9F6] border border-[#E5E2DA] flex items-center justify-center text-[#536B5D]">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-semibold text-[#262626]">
                Không thể hiển thị nội dung lúc này
              </h1>
              <p className="text-sm text-[#73736D] leading-relaxed">
                Đã xảy ra sự cố kết nối hoặc phân quyền dữ liệu. Bạn có thể tải
                lại trang để tiếp tục.
              </p>
            </div>
            <div className="pt-2">
              <Button
                variant="primary"
                size="md"
                leftIcon={<RotateCcw className="w-4 h-4" />}
                onClick={this.handleReload}
              >
                Tải lại ứng dụng
              </Button>
            </div>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
