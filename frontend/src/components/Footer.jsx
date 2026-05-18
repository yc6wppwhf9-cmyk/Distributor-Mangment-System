import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
    Mail, MapPin, Phone, ShieldCheck, Clock, FileText,
    Truck, Lock, Award, ChevronDown, ChevronUp,
    Facebook, Instagram, Youtube, Twitter, Download
} from 'lucide-react';
import api from '@/utils/api';

const Footer = () => {
    // State for mobile accordions
    const [openSection, setOpenSection] = useState(null);
    const [categories, setCategories] = useState([]);

    useEffect(() => {
        const fetchCategories = async () => {
            try {
                const res = await api.get('/categories');
                setCategories(Array.isArray(res.data) ? res.data : []);
            } catch (err) {
                console.error("Failed to fetch categories for footer", err);
            }
        };
        fetchCategories();
    }, []);

    const toggleSection = (section) => {
        setOpenSection(openSection === section ? null : section);
    };

    const FooterSection = ({ title, children, id }) => (
        <div className="border-b border-white/10 md:border-none">
            <button
                onClick={() => toggleSection(id)}
                className="flex items-center justify-between w-full py-5 md:py-0 text-left group"
            >
                <h4 className="font-black uppercase tracking-widest text-[11px] text-white md:text-neutral-500 md:mb-6 group-hover:text-red-500 transition-colors">{title}</h4>
                <div className="md:hidden text-white/50 group-hover:text-white transition-colors">
                    {openSection === id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
            </button>
            <div className={`overflow-hidden transition-all duration-300 ${openSection === id ? 'max-h-96 opacity-100 pb-6' : 'max-h-0 opacity-0 md:max-h-none md:opacity-100 md:pb-0'}`}>
                {children}
            </div>
        </div>
    );

    return (
        <footer className="bg-black dark:bg-black font-['Outfit'] mt-auto text-white border-t border-white/5">
            {/* Why Partner With Us Section - Premium Value Props */}
            <div className="border-b border-white/10 bg-white/[0.02]">
                <div className="max-w-[1440px] mx-auto px-6 py-12 md:py-16">
                    <div className="text-center mb-10 md:mb-14">
                        <div className="w-12 h-1 bg-red-600 mx-auto mb-4" />
                        <h3 className="text-xl md:text-3xl font-black uppercase tracking-tight text-white mb-2">Why Partner With Priority?</h3>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 md:gap-12 text-center">
                        <div className="flex flex-col items-center gap-4 group">
                            <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center border border-white/10 group-hover:border-red-600/50 group-hover:bg-red-600/10 transition-all duration-300">
                                <Truck className="w-7 h-7 text-white stroke-1 group-hover:text-red-500 transition-colors" />
                            </div>
                            <div>
                                <h5 className="font-bold text-sm uppercase tracking-wide mb-1.5">Swift Shipping</h5>
                                <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[160px] mx-auto">Dispatch within 48hrs across all nationwide hubs.</p>
                            </div>
                        </div>
                        <div className="flex flex-col items-center gap-4 group">
                            <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center border border-white/10 group-hover:border-red-600/50 group-hover:bg-red-600/10 transition-all duration-300">
                                <Lock className="w-7 h-7 text-white stroke-1 group-hover:text-red-500 transition-colors" />
                            </div>
                            <div>
                                <h5 className="font-bold text-sm uppercase tracking-wide mb-1.5">Secure Payments</h5>
                                <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[160px] mx-auto">100% secure B2B transaction gateways.</p>
                            </div>
                        </div>
                        <div className="flex flex-col items-center gap-4 group">
                            <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center border border-white/10 group-hover:border-red-600/50 group-hover:bg-red-600/10 transition-all duration-300">
                                <ShieldCheck className="w-7 h-7 text-white stroke-1 group-hover:text-red-500 transition-colors" />
                            </div>
                            <div>
                                <h5 className="font-bold text-sm uppercase tracking-wide mb-1.5">Brand Warranty</h5>
                                <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[160px] mx-auto">Official manufacturer warranty on all bulk lots.</p>
                            </div>
                        </div>
                        <div className="flex flex-col items-center gap-4 group">
                            <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center border border-white/10 group-hover:border-red-600/50 group-hover:bg-red-600/10 transition-all duration-300">
                                <Award className="w-7 h-7 text-white stroke-1 group-hover:text-red-500 transition-colors" />
                            </div>
                            <div>
                                <h5 className="font-bold text-sm uppercase tracking-wide mb-1.5">Genuine Quality</h5>
                                <p className="text-[11px] text-neutral-500 leading-relaxed max-w-[160px] mx-auto">Certified direct-from-factory authentic products.</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Links Section */}
            <div className="max-w-[1440px] mx-auto px-6 py-8 md:py-20">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12">
                    {/* Brand Column (Span 4) */}
                    <div className="py-8 md:py-0 space-y-6 md:col-span-4 border-b border-white/10 md:border-none">
                        <div className="flex items-center gap-2">
                            <img src="/Priority Logo.png" alt="Priority Bags" className="h-8 brightness-0 invert opacity-90" />
                        </div>
                        <p className="text-xs text-neutral-400 leading-relaxed max-w-xs font-medium">
                            Redefining distribution with speed, style, and reliability.
                        </p>
                        <div className="flex gap-4 pt-2">
                            <a href="https://www.facebook.com/share/16nwvio56J/?mibextid=wwXIfr" target="_blank" rel="noreferrer" className="w-8 h-8 flex items-center justify-center bg-white/5 rounded-full hover:bg-white hover:text-black transition-all duration-300"><Facebook size={14} /></a>
                            <a href="https://www.instagram.com/priority.bags?igsh=OXJ6d3I5MXM0djU3" target="_blank" rel="noreferrer" className="w-8 h-8 flex items-center justify-center bg-white/5 rounded-full hover:bg-white hover:text-black transition-all duration-300"><Instagram size={14} /></a>
                            <a href="https://youtube.com/@prioritybags?si=MvAj7X6_M2L_-ago" target="_blank" rel="noreferrer" className="w-8 h-8 flex items-center justify-center bg-white/5 rounded-full hover:bg-white hover:text-black transition-all duration-300"><Youtube size={14} /></a>
                        </div>
                    </div>

                    {/* Quick & Support (Span 2 each) */}
                    <div className="md:col-span-2">
                        <FooterSection title="Quick Links" id="quick">
                            <ul className="space-y-3">
                                <li><Link to="/category/all" className="text-xs md:text-sm font-bold text-neutral-400 hover:text-white transition-colors">Latest Collection</Link></li>
                                <li><Link to="/dashboard" className="text-xs md:text-sm font-bold text-neutral-400 hover:text-white transition-colors">Dashboard</Link></li>
                                <li><Link to="/cart" className="text-xs md:text-sm font-bold text-neutral-400 hover:text-white transition-colors">My Cart</Link></li>
                            </ul>
                        </FooterSection>
                    </div>

                    <div className="md:col-span-2">
                        <FooterSection title="Distributor Support" id="support">
                            <ul className="space-y-3">
                                <li><Link to="/returns" className="text-xs md:text-sm font-bold text-neutral-400 hover:text-white transition-colors">Returns & Damage</Link></li>
                                <li><Link to="/terms" className="text-xs md:text-sm font-bold text-neutral-400 hover:text-white transition-colors">Terms of Trade</Link></li>
                            </ul>
                        </FooterSection>
                    </div>

                    <div className="md:col-span-4">
                        <FooterSection title="Contact Us" id="contact">
                            <ul className="space-y-6">
                                <li className="flex items-center gap-4 group">
                                    <div className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/5 group-hover:bg-red-600/10 transition-colors">
                                        <Phone size={18} className="text-red-600 group-hover:text-red-500 transition-colors" />
                                    </div>
                                    <span className="text-sm font-bold text-neutral-300 group-hover:text-white transition-colors">+917700947901</span>
                                </li>
                                <li className="flex items-center gap-4 group">
                                    <div className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/5 group-hover:bg-red-600/10 transition-colors">
                                        <Mail size={18} className="text-red-600 group-hover:text-red-500 transition-colors" />
                                    </div>
                                    <span className="text-sm font-bold text-neutral-300 group-hover:text-white transition-colors">enquiry@hscvpl.com</span>
                                </li>
                                <li className="flex items-start gap-4 group">
                                    <div className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/5 group-hover:bg-red-600/10 transition-colors mt-1 shrink-0">
                                        <MapPin size={24} className="text-red-600 group-hover:text-red-500 transition-colors" />
                                    </div>
                                    <span className="text-sm font-medium text-neutral-400 group-hover:text-white transition-colors leading-relaxed">
                                        1008-1010, Universal Majestic Building, Ghatkopar- Mankhurd Link Road, Near RBK Kanakiya School, Chembur West, Mumbai 400043.
                                    </span>
                                </li>
                            </ul>
                        </FooterSection>
                    </div>
                </div>

                <div className="mt-16 pt-8 border-t border-white/10 flex flex-col md:flex-row items-center justify-between gap-4">
                    <p className="text-neutral-600 text-[10px] font-bold uppercase tracking-widest text-center md:text-left">
                        © {new Date().getFullYear()} High Spirit Commercial Ventures Pvt Ltd. Restricted Access.
                    </p>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
