import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { ShieldAlert, Download } from 'lucide-react';
import { isAuthenticated } from '../utils/auth';
import api from '../utils/api';

const ReturnPolicyPage = () => {
    const [cartCount, setCartCount] = useState(0);
    const { hash } = useLocation();

    useEffect(() => {
        if (hash) {
            const id = hash.replace('#', '');
            const element = document.getElementById(id);
            if (element) {
                setTimeout(() => {
                    element.scrollIntoView({ behavior: 'smooth' });
                }, 100);
            }
        } else {
            window.scrollTo(0, 0);
        }
    }, [hash]);

    useEffect(() => {
        if (isAuthenticated()) {
            fetchCartCount();
        }
    }, []);

    const fetchCartCount = async () => {
        try {
            const response = await api.get('/cart');
            setCartCount(response.data.items?.length || 0);
        } catch (error) {
            console.error('Failed to load cart:', error);
        }
    };

    return (
        <div className="min-h-screen bg-white dark:bg-black font-['Outfit'] transition-colors duration-300">
            <Navbar cartCount={cartCount} />

            <main className="max-w-4xl mx-auto px-6 pt-24 pb-20">
                <div className="text-center mb-16">
                    <div className="inline-block p-2 px-4 rounded-full bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 mb-4">
                        <span className="text-xs font-bold uppercase tracking-widest text-neutral-500">Legal & Compliance</span>
                    </div>
                    <h1 className="text-3xl md:text-5xl font-black text-neutral-900 dark:text-white uppercase tracking-tight mb-4">
                        Return & <span className="text-red-600">Damage Policy</span>
                    </h1>
                    <p className="text-neutral-500 dark:text-neutral-400 max-w-2xl mx-auto leading-relaxed mb-8">
                        Please review our policies regarding damaged goods, defective luggage, and the warranty process.
                    </p>

                    <a
                        href="/documents/Return_Policy.pdf"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-6 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 font-bold rounded-xl hover:border-red-600 hover:text-red-600 transition-all shadow-sm hover:shadow-md group"
                    >
                        <Download className="w-4 h-4 text-neutral-400 group-hover:text-red-600 transition-colors" />
                        <span>Download Official PDF</span>
                    </a>
                </div>

                {/* Return & Damage Policy Section */}
                <section id="returns" className="bg-neutral-50 dark:bg-neutral-900/50 p-6 md:p-10 rounded-3xl border border-neutral-100 dark:border-neutral-800">
                    <div className="flex items-center gap-3 mb-8 border-b border-neutral-200 dark:border-neutral-700 pb-4">
                        <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center">
                            <ShieldAlert className="w-5 h-5 text-red-600" />
                        </div>
                        <h2 className="text-2xl font-bold text-neutral-900 dark:text-white uppercase tracking-wider">Return & Damage Policy</h2>
                    </div>

                    <div className="space-y-8 text-neutral-600 dark:text-neutral-300 leading-relaxed">
                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2">Reporting Damages</h3>
                            <p>
                                Authorized distributors must inspect all shipments immediately upon arrival. visible carton damage must be noted on the Transporter's Receipt (LR). Internal product damage or manufacturing defects must be reported within <strong>7 days of receipt</strong> via the "Support" section or email to <a href="mailto:enquiry@hscvpl.com" className="text-red-600 hover:underline">enquiry@hscvpl.com</a>. Claims made after 7 days will not be entertained.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2">Eligible Returns</h3>
                            <ul className="grid grid-cols-1 md:grid-cols-2 gap-3 pl-2">
                                <li className="flex items-center gap-2 text-sm bg-white dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700">
                                    <span className="w-2 h-2 rounded-full bg-green-500"></span> Manufacturing defects (stitching, zippers).
                                </li>
                                <li className="flex items-center gap-2 text-sm bg-white dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700">
                                    <span className="w-2 h-2 rounded-full bg-green-500"></span> Wrong SKU delivered.
                                </li>
                                <li className="flex items-center gap-2 text-sm bg-white dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700">
                                    <span className="w-2 h-2 rounded-full bg-green-500"></span> Transit damage (with photo proof).
                                </li>
                                <li className="flex items-center gap-2 text-sm bg-white dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700 opacity-50">
                                    <span className="w-2 h-2 rounded-full bg-red-500"></span> Unsold inventory (Not Eligible).
                                </li>
                            </ul>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2">Resolution Process</h3>
                            <ol className="list-decimal pl-5 space-y-2 marker:text-red-600 marker:font-bold">
                                <li>Submit a claim with Clear Photos/Video of the defect.</li>
                                <li>Our Quality Control (QC) team will validate the claim within 48 hours.</li>
                                <li>Approved returns will be processed via Credit Note (CN) credited to your distributor ledger.</li>
                                <li>Physical return of goods may be waived for minor values at company discretion; otherwise, reverse pickup will be arranged.</li>
                            </ol>
                        </div>

                        <div className="pt-6 mt-6 border-t border-neutral-200 dark:border-neutral-700">
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-3">Luggage Warranty Policy</h3>
                            <p className="mb-4">
                                HIGH SPIRIT COMMERCIAL VENTURES PVT LTD, the Company hereby provides warranty on all luggage items for the period mentioned on the baggage tag from the date of purchase. The luggage carries limited warranty against manufacturing defects only.
                            </p>

                            <h4 className="font-semibold text-neutral-800 dark:text-neutral-200 mb-2">The warranty shall not cover:</h4>
                            <ul className="list-[lower-alpha] pl-5 mb-6 space-y-1">
                                <li>Damages resulting from mishandling, negligence, surface scratches, unauthorized repair, tampering.</li>
                                <li>Wheel wear and tear.</li>
                                <li>Zip damage due to overloading.</li>
                                <li>Damages from mishandling and abuse in transit by the carrier company (Airlines etc.).</li>
                            </ul>

                            <ol className="list-decimal pl-5 space-y-3 marker:text-red-600 marker:font-bold">
                                <li>The Company will undertake to repair/replace the defective piece within a reasonable period of time, at its own discretion; and its decision as to the nature of the defects and applicability of this Warranty, is final.</li>
                                <li>The Company is free to change its product specifications without prior written notice and in case spare parts for given model is unavailable, the Company may at its discretion, offer an equivalent resolution.</li>
                                <li>To avail warranty, a customer must send an email to <a href="mailto:enquiry@hscvpl.com" className="text-red-600 font-bold hover:underline">enquiry@hscvpl.com</a> or may call the customer care number given by the Company.</li>
                            </ol>
                        </div>
                    </div>
                </section>

                <div className="mt-12 text-center">
                    <p className="text-xs text-neutral-400">
                        Last Updated: {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}. The company reserves the right to amend policies without notice.
                    </p>
                </div>

            </main>
            <Footer />
        </div>
    );
};

export default ReturnPolicyPage;
