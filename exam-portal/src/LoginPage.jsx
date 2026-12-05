import { useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { ArrowRightOutlined, LockOutlined, SafetyCertificateOutlined } from '@ant-design/icons';

export default function LoginPage({ onLogin, error, loading }) {
  const [formError, setFormError] = useState('');

  const submit = async (values) => {
    setFormError('');
    try {
      await onLogin(values);
    } catch (loginError) {
      setFormError(loginError.message);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#101c3a] px-5 py-12">
      <div className="absolute -left-36 -top-32 h-96 w-96 rounded-full bg-blue-500/20 blur-3xl" />
      <div className="absolute -bottom-40 -right-20 h-[30rem] w-[30rem] rounded-full bg-cyan-400/10 blur-3xl" />
      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[30px] bg-white shadow-2xl shadow-slate-950/30 md:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden flex-col justify-between bg-gradient-to-br from-[#1c2b54] via-[#223a72] to-[#4264db] p-12 text-white md:flex">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15 text-xl font-black">M</div>
            <div>
              <p className="text-sm font-bold tracking-wide">MARIGOLD PUBLIC SCHOOL</p>
              <p className="mt-0.5 text-xs text-blue-100/70">Behror · Rajasthan</p>
            </div>
          </div>
          <div className="max-w-sm">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-blue-50">
              <SafetyCertificateOutlined /> EXAMINATION OFFICE
            </div>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight">Every opportunity, thoughtfully organised.</h1>
            <p className="mt-5 text-sm leading-7 text-blue-100/80">
              One place to plan school exams, award scholarships, and bring city-wide competitions to life.
            </p>
          </div>
          <p className="text-xs text-blue-100/50">MGPS · Examination & Events Management</p>
        </section>

        <section className="flex items-center px-7 py-12 sm:px-12">
          <div className="mx-auto w-full max-w-sm">
            <div className="mb-8 flex items-center gap-3 md:hidden">
              <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#eaf0ff] font-black text-[#4768e8]">M</div>
              <div>
                <p className="text-sm font-extrabold text-[#1e2b48]">MGPS EXAM OFFICE</p>
                <p className="text-xs text-slate-500">Marigold Public School</p>
              </div>
            </div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4768e8]">Welcome back</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#1e2b48]">Sign in to continue</h2>
            <p className="mt-3 text-sm leading-6 text-slate-500">Use your existing MGPS ERP administrator or clerk account.</p>
            {(formError || error) && (
              <Alert className="mt-6" type="error" showIcon message={formError || error} />
            )}
            <Form layout="vertical" className="mt-8" onFinish={submit} requiredMark={false}>
              <Form.Item
                label={<span className="font-semibold text-slate-700">ERP username</span>}
                name="username"
                rules={[{ required: true, message: 'Enter your ERP username.' }]}
              >
                <Input size="large" placeholder="ADM-001 or CLK-001" autoComplete="username" />
              </Form.Item>
              <Form.Item
                label={<span className="font-semibold text-slate-700">Password</span>}
                name="password"
                rules={[{ required: true, message: 'Enter your password.' }]}
              >
                <Input.Password
                  size="large"
                  placeholder="Your ERP password"
                  autoComplete="current-password"
                  prefix={<LockOutlined className="text-slate-400" />}
                />
              </Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                size="large"
                block
                loading={loading}
                className="mt-2"
                icon={<ArrowRightOutlined />}
                iconPosition="end"
              >
                Sign in to Exam Office
              </Button>
              <a href="/student" className="mt-5 block text-center text-sm font-semibold text-[#4768e8] hover:text-[#314fc0]">
                Student scholarship exam portal →
              </a>
            </Form>
            <p className="mt-7 text-center text-xs leading-5 text-slate-400">
              Secure sign-in powered by the MGPS ERP API.<br />Only administrator and clerk accounts can access this portal.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
