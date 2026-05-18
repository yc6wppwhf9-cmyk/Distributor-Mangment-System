import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ArrowLeft, AreaChart as AreaChartIcon, Download, TrendingUp, Activity, Zap, AlertTriangle, Users } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api from '../utils/api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { getUser } from '@/utils/auth';
import { motion } from 'framer-motion';

const AnalyticsDashboard = () => {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [advancedAnalytics, setAdvancedAnalytics] = useState(null);
    const [analyticsDateFilter, setAnalyticsDateFilter] = useState({ start: '', end: '' });

    useEffect(() => {
        loadData();
    }, [analyticsDateFilter]);

    const loadData = async () => {
        setLoading(true);
        try {
            const params = {};
            if (analyticsDateFilter.start) params.start = analyticsDateFilter.start;
            if (analyticsDateFilter.end) params.end = analyticsDateFilter.end;

            const response = await api.get('/admin/advanced-analytics', { params });
            setAdvancedAnalytics(response.data);
        } catch (error) {
            console.error("Analytics fetch error:", error);
            toast.error('Failed to load analytics data');
        } finally {
            setLoading(false);
        }
    };

    if (loading && !advancedAnalytics) {
        return (
            <div className="min-h-screen bg-white dark:bg-black font-['Outfit']">
                <Navbar />
                <div className="flex flex-col items-center justify-center py-32 space-y-4">
                    <div className="w-12 h-12 border-4 border-neutral-200 border-t-neutral-900 rounded-full animate-spin"></div>
                    <p className="text-neutral-400 font-bold animate-pulse">Loading Analysis...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-white dark:bg-black font-['Outfit']">
            <Navbar />

            <div className="max-w-[1440px] mx-auto px-4 md:px-12 py-10 md:py-16 mt-16">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                    <div className="flex flex-col gap-4">
                        <Button
                            variant="ghost"
                            onClick={() => navigate('/admin')}
                            className="self-start -ml-4 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-bold"
                        >
                            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
                        </Button>
                        <div>
                            <span className="text-red-600 font-black uppercase tracking-[0.3em] text-[10px] mb-2 block">Admin Portal</span>
                            <h1 className="text-3xl md:text-5xl font-black uppercase tracking-tighter text-slate-900 dark:text-white">
                                Stock & Sales Analysis
                            </h1>
                        </div>
                    </div>
                </div>

                <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
                    {/* Professional Report Header */}
                    <div className="bg-neutral-900 border border-neutral-800 rounded-[40px] p-8 md:p-12 text-white shadow-2xl relative overflow-hidden">
                        <div className="absolute top-0 right-0 w-64 h-64 bg-red-600/10 blur-[100px] rounded-full -mr-32 -mt-32"></div>
                        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
                            <div>
                                <div className="flex items-center gap-3 mb-4">
                                    <div className="w-10 h-10 bg-red-600 rounded-2xl flex items-center justify-center">
                                        <AreaChartIcon className="w-5 h-5 text-white" />
                                    </div>
                                    <span className="text-[10px] font-black uppercase tracking-[0.3em] text-red-500">Executive Report</span>
                                </div>
                                <h2 className="text-4xl md:text-5xl font-black tracking-tight mb-2">Performance Analytics</h2>
                                <p className="text-neutral-400 font-medium max-w-md">Comprehensive business intelligence and stock alerts for {getUser()?.name}.</p>
                            </div>

                            <div className="bg-neutral-800/50 backdrop-blur-md p-6 rounded-3xl border border-neutral-700/50 flex flex-wrap items-center gap-4">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest ml-1">Date Range</label>
                                    <div className="flex items-center gap-2">
                                        <Input
                                            type="date"
                                            value={analyticsDateFilter.start}
                                            onChange={(e) => setAnalyticsDateFilter(prev => ({ ...prev, start: e.target.value }))}
                                            className="bg-neutral-900 border-neutral-700 text-white h-10 w-36 rounded-xl text-xs font-bold"
                                        />
                                        <span className="text-neutral-600 text-sm font-bold">to</span>
                                        <Input
                                            type="date"
                                            value={analyticsDateFilter.end}
                                            onChange={(e) => setAnalyticsDateFilter(prev => ({ ...prev, end: e.target.value }))}
                                            className="bg-neutral-900 border-neutral-700 text-white h-10 w-36 rounded-xl text-xs font-bold"
                                        />
                                        <Button onClick={() => loadData()} className="h-10 bg-red-600 hover:bg-red-700 text-white font-black rounded-xl px-6 active:scale-95 transition-all text-xs">
                                            Apply
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {advancedAnalytics && advancedAnalytics.sales_velocity && Array.isArray(advancedAnalytics.sales_velocity) ? (
                        <>
                            {/* KPI Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-2xl transition-all">
                                    <div className="flex justify-between items-start mb-6">
                                        <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center">
                                            <TrendingUp className="w-7 h-7" />
                                        </div>
                                        <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-tighter ${advancedAnalytics.growth_rate >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
                                            {advancedAnalytics.growth_rate >= 0 ? '+' : ''}{advancedAnalytics.growth_rate}% Growth
                                        </div>
                                    </div>
                                    <div className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-1">
                                        ₹{advancedAnalytics.sales_velocity.reduce((acc, curr) => acc + curr.sales, 0).toLocaleString()}
                                    </div>
                                    <div className="text-sm text-neutral-400 font-bold uppercase tracking-widest">Total Revenue (Selected Period)</div>
                                </div>

                                <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-2xl transition-all">
                                    <div className="w-14 h-14 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center mb-6">
                                        <Activity className="w-7 h-7" />
                                    </div>
                                    <div className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-1">
                                        {advancedAnalytics.sales_velocity.reduce((acc, curr) => acc + curr.count, 0)}
                                    </div>
                                    <div className="text-sm text-neutral-400 font-bold uppercase tracking-widest">Total Orders Handled</div>
                                </div>

                                <div className="bg-white dark:bg-neutral-900 p-8 rounded-[32px] border border-neutral-100 dark:border-neutral-800 shadow-sm hover:shadow-2xl transition-all">
                                    <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mb-6">
                                        <Zap className="w-7 h-7" />
                                    </div>
                                    <div className="text-4xl font-black text-neutral-900 dark:text-neutral-100 mb-1">
                                        {advancedAnalytics.distributor_health.filter(d => d.score > 70).length}
                                    </div>
                                    <div className="text-sm text-neutral-400 font-bold uppercase tracking-widest">Best Performing Distributors</div>
                                </div>
                            </div>

                            {/* Sales Chart */}
                            <div className="bg-white dark:bg-black p-8 md:p-12 rounded-[50px] border border-neutral-100 dark:border-neutral-800 shadow-xl">
                                <div className="flex justify-between items-center mb-12">
                                    <div>
                                        <h3 className="text-2xl font-black text-neutral-900 dark:text-neutral-100">Daily Sales Trend</h3>
                                        <p className="text-xs text-neutral-500 font-bold uppercase tracking-widest">Revenue analysis for the selected time window</p>
                                    </div>
                                </div>
                                <div className="h-[400px] w-full">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={advancedAnalytics.sales_velocity}>
                                            <defs>
                                                <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor="#EF4444" stopOpacity={0.3} />
                                                    <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.3} />
                                            <XAxis
                                                dataKey="date"
                                                axisLine={false}
                                                tickLine={false}
                                                tick={{ fontSize: 10, fontWeight: 700, fill: '#94A3B8' }}
                                                dy={10}
                                                tickFormatter={(str) => {
                                                    const d = new Date(str);
                                                    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
                                                }}
                                            />
                                            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 700, fill: '#94A3B8' }} tickFormatter={(val) => `₹${val >= 1000 ? (val / 1000) + 'k' : val}`} />
                                            <Tooltip
                                                contentStyle={{ backgroundColor: '#000', color: '#fff', borderRadius: '24px', border: 'none', padding: '16px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}
                                                itemStyle={{ color: '#fff', fontWeight: 900, textTransform: 'uppercase', fontSize: '10px' }}
                                                labelStyle={{ color: '#64748B', fontWeight: 900, marginBottom: '8px' }}
                                            />
                                            <Area type="monotone" dataKey="sales" stroke="#EF4444" strokeWidth={4} fillOpacity={1} fill="url(#colorSales)" />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                {/* Low Stock Alerts */}
                                <div className="bg-white dark:bg-black p-8 rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl">
                                    <div className="flex items-center gap-4 mb-8">
                                        <div className="w-12 h-12 bg-orange-50 dark:bg-orange-950/30 rounded-2xl flex items-center justify-center text-orange-600 dark:text-orange-400">
                                            <AlertTriangle className="w-6 h-6" />
                                        </div>
                                        <div>
                                            <h3 className="text-xl font-black text-neutral-900 dark:text-neutral-100">Low Stock Alerts</h3>
                                            <p className="text-[10px] text-neutral-500 font-bold uppercase tracking-widest">Inventory warning based on daily sales</p>
                                        </div>
                                    </div>
                                    <div className="space-y-4">
                                        {advancedAnalytics.demand_forecast.map((item, idx) => (
                                            <div key={idx} className="flex items-center justify-between p-5 bg-neutral-50 dark:bg-neutral-900/50 rounded-3xl border border-neutral-100 dark:border-neutral-800 transition-all group hover:bg-white dark:hover:bg-neutral-900 hover:shadow-lg">
                                                <div className="flex items-center gap-4">
                                                    <div className="w-10 h-10 bg-white dark:bg-neutral-800 rounded-xl flex items-center justify-center font-black text-xs text-neutral-400 border border-neutral-100 dark:border-neutral-700">
                                                        {idx + 1}
                                                    </div>
                                                    <div className="max-w-[200px]">
                                                        <div className="font-black text-neutral-900 dark:text-neutral-100 text-sm truncate">{item.name}</div>
                                                        <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">{item.velocity} units / day avg</div>
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className={`text-xs font-black uppercase tracking-widest ${item.stock_out_days < 7 ? 'text-red-600 animate-pulse' : 'text-emerald-600'}`}>
                                                        {item.stock_out_days <= 0 ? 'Out of Stock' : `${item.stock_out_days} Days Left`}
                                                    </div>
                                                    <div className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest">{item.current_stock} currently in stock</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Distributor Performance */}
                                <div className="bg-white dark:bg-black p-8 rounded-[40px] border border-neutral-100 dark:border-neutral-800 shadow-xl">
                                    <div className="flex items-center gap-4 mb-8">
                                        <div className="w-12 h-12 bg-purple-50 dark:bg-purple-950/30 rounded-2xl flex items-center justify-center text-purple-600 dark:text-purple-400">
                                            <Users className="w-6 h-6" />
                                        </div>
                                        <div>
                                            <h3 className="text-xl font-black text-neutral-900 dark:text-neutral-100">Distributor Performance</h3>
                                            <p className="text-[10px] text-neutral-500 font-bold uppercase tracking-widest">Best performing partners</p>
                                        </div>
                                    </div>
                                    <div className="space-y-4">
                                        {advancedAnalytics.distributor_health.slice(0, 10).map((dist, idx) => (
                                            <div key={idx} className="flex items-center gap-6 p-5 bg-neutral-50 dark:bg-neutral-900/50 rounded-3xl border border-neutral-100 dark:border-neutral-800">
                                                <div className="flex-1">
                                                    <div className="flex justify-between items-center mb-2">
                                                        <span className="font-black text-neutral-900 dark:text-neutral-100 text-sm">{dist.name}</span>
                                                        <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest ${dist.category === 'Elite' ? 'bg-indigo-600 text-white' :
                                                            dist.category === 'Stable' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                                                            }`}>
                                                            {dist.category || 'Standard'}
                                                        </span>
                                                    </div>
                                                    <div className="h-2 w-full bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden">
                                                        <motion.div
                                                            initial={{ width: 0 }}
                                                            animate={{ width: `${dist.score}%` }}
                                                            className={`h-full rounded-full ${dist.score > 70 ? 'bg-indigo-500' :
                                                                dist.score > 40 ? 'bg-emerald-500' : 'bg-red-500'
                                                                }`}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="text-right min-w-[40px]">
                                                    <span className="text-lg font-black text-neutral-900 dark:text-neutral-100">{dist.score}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="h-96 flex flex-col items-center justify-center bg-neutral-50 dark:bg-neutral-900 rounded-[50px] border border-dashed border-neutral-200 dark:border-neutral-800">
                            <AreaChartIcon className="w-12 h-12 text-neutral-300 mb-4" />
                            <p className="text-neutral-400 font-bold">Configure filters and apply to generate report</p>
                        </div>
                    )}
                </div>
            </div>
            <Footer />
        </div>
    );
};

export default AnalyticsDashboard;
