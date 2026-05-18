import React, { useState, useEffect } from 'react';
import { X, Share, PlusSquare, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const InstallPWA = () => {
    const [showPrompt, setShowPrompt] = useState(false);
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [isIOS, setIsIOS] = useState(false);

    useEffect(() => {
        // Check if app is already installed (standalone mode)
        const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
            window.navigator.standalone === true;

        if (isStandalone) {
            return;
        }

        // Check if user has already seen the prompt
        const hasSeenPrompt = localStorage.getItem('hasSeenInstallPrompt');
        if (hasSeenPrompt) {
            return;
        }

        // Detect iOS
        const userAgent = window.navigator.userAgent.toLowerCase();
        const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
        setIsIOS(isIOSDevice);

        if (isIOSDevice) {
            // For iOS, show prompt after delay
            const timer = setTimeout(() => {
                setShowPrompt(true);
            }, 3000);
            return () => clearTimeout(timer);
        } else {
            // For Android/Desktop, wait for beforeinstallprompt
            const handleBeforeInstallPrompt = (e) => {
                e.preventDefault();
                setDeferredPrompt(e);
                // Show prompt after a small delay
                setTimeout(() => {
                    setShowPrompt(true);
                }, 3000);
            };

            window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

            return () => {
                window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            };
        }
    }, []);

    const handleInstallClick = () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            deferredPrompt.userChoice.then((choiceResult) => {
                if (choiceResult.outcome === 'accepted') {
                    console.log('User accepted the install prompt');
                } else {
                    console.log('User dismissed the install prompt');
                }
                setDeferredPrompt(null);
                handleClose();
            });
        }
    };

    const handleClose = () => {
        setShowPrompt(false);
        localStorage.setItem('hasSeenInstallPrompt', 'true');
    };

    return (
        <AnimatePresence>
            {showPrompt && (
                <motion.div
                    initial={{ opacity: 0, y: 50 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 50 }}
                    className="fixed bottom-4 left-4 right-4 z-50 md:left-auto md:right-4 md:w-96"
                >
                    <div className="bg-white dark:bg-neutral-900 rounded-xl shadow-2xl p-6 border border-neutral-200 dark:border-neutral-800 relative overflow-hidden">
                        {/* Background decoration */}
                        <div className="absolute -top-12 -right-12 w-24 h-24 bg-[#d91e26]/10 rounded-full blur-2xl" />

                        <button
                            onClick={handleClose}
                            className="absolute top-2 right-2 p-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                        >
                            <X className="w-5 h-5 text-neutral-500" />
                        </button>

                        <div className="flex items-start gap-4">
                            <div className="bg-[#d91e26]/10 p-3 rounded-xl shrink-0">
                                <Download className="w-6 h-6 text-[#d91e26]" />
                            </div>

                            <div className="flex-1">
                                <h3 className="font-semibold text-lg text-neutral-900 dark:text-white mb-1">
                                    Install Priority Bags
                                </h3>
                                <p className="text-sm text-neutral-600 dark:text-neutral-400 mb-4">
                                    Install our app for a better experience and easier access to your orders.
                                </p>

                                {isIOS ? (
                                    <div className="space-y-3 bg-neutral-50 dark:bg-neutral-800/50 p-3 rounded-lg text-sm text-neutral-600 dark:text-neutral-400">
                                        <div className="flex items-center gap-2">
                                            <span className="flex items-center justify-center w-6 h-6 bg-white dark:bg-neutral-700 rounded-full shadow-sm text-xs font-bold shrink-0">1</span>
                                            <span>Tap the <Share className="w-4 h-4 inline mx-1" /> Share button</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="flex items-center justify-center w-6 h-6 bg-white dark:bg-neutral-700 rounded-full shadow-sm text-xs font-bold shrink-0">2</span>
                                            <span>Select <PlusSquare className="w-4 h-4 inline mx-1" /> Add to Home Screen</span>
                                        </div>
                                    </div>
                                ) : (
                                    <button
                                        onClick={handleInstallClick}
                                        className="w-full flex items-center justify-center gap-2 bg-[#d91e26] hover:bg-[#b0181f] text-white py-2.5 px-4 rounded-lg font-medium transition-colors shadow-lg shadow-[#d91e26]/20"
                                    >
                                        <Download className="w-4 h-4" />
                                        Install App
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

export default InstallPWA;
