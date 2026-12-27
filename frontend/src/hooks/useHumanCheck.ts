import { useCallback, useEffect, useState } from 'react';
import { authApi, type LoginQuestion } from '../services/api';

/**
 * A sum from the server and the person's answer to it, for components/auth/HumanCheck.
 * Each question takes one answer: call renew() after a refused try. `active` is
 * false while the page isn't asking, or is sending the answer.
 */
export function useHumanCheck(active: boolean) {
  const [question, setQuestion] = useState<LoginQuestion | null>(null);
  const [sum, setDigits] = useState('');

  const load = useCallback(() => {
    authApi.loginQuestion().then((r) => setQuestion(r.data)).catch(() => {});
  }, []);
  const renew = useCallback(() => {
    setDigits('');
    setQuestion(null);
    load();
  }, [load]);

  useEffect(load, [load]);
  // Asks again when the server didn't answer, and before the ten minutes a question is good for.
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(renew, question ? 9 * 60_000 : 5000);
    return () => clearTimeout(timer);
  }, [question, active, renew]);

  return {
    question, sum, renew,
    setSum: (text: string) => setDigits(text.replace(/\D/g, '').slice(0, 3)),
    /** What to send, or null until there is an answer. */
    answer: question && sum ? { question: question.question, signature: question.signature, answer: sum } : null,
  };
}
