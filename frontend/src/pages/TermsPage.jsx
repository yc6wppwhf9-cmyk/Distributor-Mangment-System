import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { FileText, ShieldAlert, Download } from 'lucide-react';
import { isAuthenticated } from '../utils/auth';
import api from '../utils/api';

const TermsPage = () => {
    const [cartCount, setCartCount] = useState(0);
    const { hash } = useLocation();

    useEffect(() => {
        // Handle scrolling to section if hash is present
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
                <div
                    className="text-center mb-16"
                >
                    <div className="inline-block p-2 px-4 rounded-full bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 mb-4">
                        <span className="text-xs font-bold uppercase tracking-widest text-neutral-500">Legal & Compliance</span>
                    </div>
                    <h1 className="text-3xl md:text-5xl font-black text-neutral-900 dark:text-white uppercase tracking-tight mb-4">
                        Terms of <span className="text-red-600">Trade</span>
                    </h1>
                    <p className="text-neutral-500 dark:text-neutral-400 max-w-2xl mx-auto leading-relaxed mb-8">
                        Please read our terms of trade carefully. As an authorized distributor, these guidelines govern our business relationship and ensure smooth operations.
                    </p>

                    <a
                        href="/documents/Terms_of_Trade.pdf"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-6 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 font-bold rounded-xl hover:border-red-600 hover:text-red-600 transition-all shadow-sm hover:shadow-md group"
                    >
                        <Download className="w-4 h-4 text-neutral-400 group-hover:text-red-600 transition-colors" />
                        <span>Download Official PDF</span>
                    </a>
                </div>

                {/* Terms of Trade Section */}
                <section
                    id="trade"
                    className="mb-16"
                >
                    <div className="flex items-center gap-3 mb-8 border-b border-neutral-100 dark:border-neutral-800 pb-4">
                        <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center">
                            <FileText className="w-5 h-5 text-red-600" />
                        </div>
                        <h2 className="text-2xl font-bold text-neutral-900 dark:text-white uppercase tracking-wider">Terms of Trade</h2>
                    </div>

                    <div className="space-y-8 text-neutral-600 dark:text-neutral-300 leading-relaxed">
                        <div>
                            <p className="mb-4 text-neutral-800 dark:text-neutral-200">
                                HIGH SPIRIT COMMERCIAL VENTURES PRIVATE LIMITED (Hereinafter to be referred to as "HSCVPL") hereby lays down the general terms of trade for its distribution across the territory of India.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">01.</span> Appointment of Distributor
                            </h3>
                            <div className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800 space-y-2">
                                <p>The Company hereby appoints the Distributor as a non-exclusive authorized distributor for the sale and distribution of the Company's products within the agreed territory.</p>
                                <p>The Distributor shall not represent itself as a franchisee or partner of the Company.</p>
                            </div>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">02.</span> Territory
                            </h3>
                            <div className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800 space-y-2">
                                <p>The distributor will operate within the designated territory as agreed mutually by and between the Company and the distributor.</p>
                                <ul className="list-disc pl-5 mt-2 space-y-1 marker:text-neutral-400">
                                    <li>Distributors shall not sell outside the assigned territory without written consent from the Company.</li>
                                    <li>The Company reserves the right to appoint additional distributors or dealers in the territory if required.</li>
                                </ul>
                            </div>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">03.</span> Pricing Policy
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                Distributor must adhere to the Company's pricing policies which will be rolled out from time to time.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">04.</span> Payment Terms
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                Distributor shall ensure that any/all payments are made within the agreed time period. Delayed payments may attract interest and suspension of further supplies. It is further noted that Distributors shall be eligible for trade discount only when payments are made within the agreed time. The Company reserves the right to accept and/or reject any trade discounts.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">05.</span> Infrastructure Support
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                The Distributors shall ensure to provide adequate and agreed infrastructure in terms of supply, storage and manpower.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">06.</span> Stock Management
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                Distributors are required to maintain adequate inventory levels to ensure continuous supply to dealers/wholeseller's and retailers within their territory.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">07.</span> Sales Channel Restrictions
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                The Distributor shall not sell the Company's products on online market places without prior written consent from the Company.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">08.</span> Returns and Damages
                            </h3>
                            <div className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                <p className="mb-2">Returns will only be accepted in case of:</p>
                                <ul className="list-disc pl-5 space-y-1 marker:text-neutral-400">
                                    <li>Manufacturing Defects.</li>
                                    <li>Transit damage reported within 7 days of delivery.</li>
                                    <li>Unsold inventories will not be accepted unless approved by a Company's representative.</li>
                                </ul>
                            </div>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">09.</span> Confidentiality
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                All business information including dealer networks, pricing information, trade secrets, and manufacturing details shall always be kept confidential. HSCVPL reserves the right to take any necessary action against the distributor who is found to violate this clause.
                            </p>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">10.</span> Termination
                            </h3>
                            <div className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                <p className="mb-2">HSCVPL reserves the right to terminate distributorship without prior notice in cases of:</p>
                                <ul className="list-disc pl-5 space-y-1 marker:text-neutral-400">
                                    <li>Payment default, if not made within the agreed time period.</li>
                                    <li>Violation of any clause mentioned above includes but not limited to territory violation.</li>
                                    <li>Unauthorised online selling.</li>
                                    <li>Misuse pertaining to brand image.</li>
                                </ul>
                            </div>
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2 flex items-center gap-2">
                                <span className="text-red-600">11.</span> Jurisdiction
                            </h3>
                            <p className="pl-8 border-l-2 border-neutral-100 dark:border-neutral-800">
                                All disputes by and between HSCVPL and Distributor shall be subject to the jurisdiction of courts at Mumbai.
                            </p>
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

export default TermsPage;
