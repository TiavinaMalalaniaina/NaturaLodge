import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '../lib/utils';

type Props = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string };

// Zone de texte qui grandit avec son contenu : jamais de barre de défilement dans un formulaire.
export const AutoTextarea: React.FC<Props> = ({ className, ...props }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // scrollHeight n'inclut pas les bordures.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} {...props} className={cn(className, 'block resize-none overflow-hidden')} />;
};
