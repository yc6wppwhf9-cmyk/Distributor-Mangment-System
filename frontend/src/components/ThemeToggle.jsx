import React, { useEffect, useState } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const ThemeToggle = ({ mobile }) => {
    const [theme, setTheme] = useState(
        localStorage.getItem('theme') || 'dark'
    );
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        const root = window.document.documentElement;

        const applyTheme = (t) => {
            root.classList.remove('dark');

            if (t === 'dark') {
                root.classList.add('dark');
            } else if (t === 'light') {
                // Already removed 'dark'
            } else {
                // system
                if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
                    root.classList.add('dark');
                }
            }
        };

        applyTheme(theme);
        localStorage.setItem('theme', theme);

        const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
        const handleChange = (e) => {
            if (theme === 'system') {
                if (e.matches) {
                    root.classList.add('dark');
                } else {
                    root.classList.remove('dark');
                }
            }
        };
        mediaQuery.addEventListener('change', handleChange);
        return () => mediaQuery.removeEventListener('change', handleChange);
    }, [theme]);

    const themes = [
        { id: 'light', icon: Sun, label: 'Light' },
        { id: 'dark', icon: Moon, label: 'Dark' },
        { id: 'system', icon: Monitor, label: 'System' },
    ];

    const currentTheme = themes.find((t) => t.id === theme) || themes[0];

    if (mobile) {
        return (
            <div className="mt-6 border-t border-neutral-100 dark:border-neutral-800 pt-6">
                <p className="px-4 text-[10px] font-black text-neutral-300 dark:text-neutral-600 uppercase tracking-widest mb-4">Settings</p>
                <div className="px-4">
                    <div className="flex flex-col gap-2">
                        <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider mb-1">Theme</span>
                        <div className="bg-neutral-100 dark:bg-neutral-900 rounded-xl p-1 flex">
                            {themes.map((t) => (
                                <button
                                    key={t.id}
                                    onClick={() => setTheme(t.id)}
                                    className={`flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${theme === t.id
                                        ? 'bg-white dark:bg-neutral-800 text-red-600 shadow-sm'
                                        : 'text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300'
                                        }`}
                                >
                                    <t.icon className="w-4 h-4" />
                                    {t.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="relative flex items-center">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="text-neutral-900 dark:text-neutral-100 hover:text-red-600 transition-colors"
                title="Toggle Theme"
            >
                <currentTheme.icon className="w-5 h-5 md:w-6 md:h-6 stroke-[2]" />
            </button>

            <AnimatePresence>
                {isOpen && (
                    <>
                        <div
                            className="fixed inset-0 z-40"
                            onClick={() => setIsOpen(false)}
                        />
                        <motion.div
                            initial={{ opacity: 0, y: -10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            className="absolute right-0 top-full mt-2 z-50 min-w-[150px] bg-white dark:bg-black rounded-xl border border-neutral-100 dark:border-neutral-800 shadow-xl overflow-hidden"
                        >
                            {themes.map((t) => (
                                <button
                                    key={t.id}
                                    onClick={() => {
                                        setTheme(t.id);
                                        setIsOpen(false);
                                    }}
                                    className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium transition-colors ${theme === t.id
                                        ? 'bg-neutral-50 dark:bg-neutral-800 text-red-600'
                                        : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-200'
                                        }`}
                                >
                                    <t.icon className="w-4 h-4" />
                                    {t.label}
                                </button>
                            ))}
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
};

export default ThemeToggle;
