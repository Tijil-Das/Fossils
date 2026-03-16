import { useState, useEffect } from 'react';
import { Plus, Trash2, CheckCircle, XCircle, TrendingUp, AlertCircle, Save, X } from 'lucide-react';
import { getMockTests, addMockTest, deleteMockTest } from '../utils/store';

// ============================================
// FORM COMPONENT
// ============================================
const MockTestForm = ({ onSubmit, onCancel }) => {
    const [formData, setFormData] = useState({
        revised: 'yes', // 'yes' | 'no'
        confidenceBefore: 5,
        confidenceAfter: 5,
        totalQuestions: 0,
        attemptedQuestions: 0,
        correctQuestions: 0,
    });

    const percentage = formData.totalQuestions > 0
        ? Math.round((formData.correctQuestions / formData.totalQuestions) * 100 * 10) / 10
        : 0;

    const handleChange = (e) => {
        const { name, value, type } = e.target;
        let val = value;

        if (type === 'number') {
            val = parseInt(value) || 0;
        }

        setFormData(prev => ({
            ...prev,
            [name]: val
        }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        onSubmit({
            ...formData,
            percentage
        });
    };

    return (
        <form onSubmit={handleSubmit} className="bg-surface border border-zinc-800 rounded-xl p-6 mb-6 animate-in fade-in slide-in-from-top-4">
            <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold flex items-center gap-2">
                    <Plus size={20} className="text-primary" />
                    Record Mock Test
                </h3>
                <button
                    type="button"
                    onClick={onCancel}
                    className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
                >
                    <X size={20} className="text-zinc-400" />
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Revision Check */}
                <div className="space-y-2">
                    <label className="text-sm text-zinc-400">Revised Properly before the test?</label>
                    <div className="flex gap-4">
                        <label className={`flex-1 p-3 rounded-lg border cursor-pointer transition-all flex items-center justify-center gap-2 ${formData.revised === 'yes' ? 'bg-green-500/10 border-green-500 text-green-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500'}`}>
                            <input
                                type="radio"
                                name="revised"
                                value="yes"
                                checked={formData.revised === 'yes'}
                                onChange={handleChange}
                                className="hidden"
                            />
                            <CheckCircle size={18} /> Yes
                        </label>
                        <label className={`flex-1 p-3 rounded-lg border cursor-pointer transition-all flex items-center justify-center gap-2 ${formData.revised === 'no' ? 'bg-red-500/10 border-red-500 text-red-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500'}`}>
                            <input
                                type="radio"
                                name="revised"
                                value="no"
                                checked={formData.revised === 'no'}
                                onChange={handleChange}
                                className="hidden"
                            />
                            <XCircle size={18} /> No
                        </label>
                    </div>
                </div>

                {/* Question Stats */}
                <div className="grid grid-cols-3 gap-4">
                    <div className="space-y-1">
                        <label className="text-xs text-zinc-400">Total Ques</label>
                        <input
                            type="number"
                            name="totalQuestions"
                            value={formData.totalQuestions}
                            onChange={handleChange}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded p-2 text-white focus:outline-none focus:border-blue-500"
                            min="0"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-xs text-zinc-400">Attempted</label>
                        <input
                            type="number"
                            name="attemptedQuestions"
                            value={formData.attemptedQuestions}
                            onChange={handleChange}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded p-2 text-white focus:outline-none focus:border-blue-500"
                            min="0"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-xs text-zinc-400">Correct</label>
                        <input
                            type="number"
                            name="correctQuestions"
                            value={formData.correctQuestions}
                            onChange={handleChange}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded p-2 text-white focus:outline-none focus:border-blue-500"
                            min="0"
                        />
                    </div>
                </div>

                {/* Confidence Scores */}
                <div className="space-y-4">
                    <div className="space-y-2">
                        <div className="flex justify-between text-xs text-zinc-400">
                            <span>Confidence BEFORE (1-10)</span>
                            <span className="text-white font-bold">{formData.confidenceBefore}</span>
                        </div>
                        <input
                            type="range"
                            name="confidenceBefore"
                            min="1"
                            max="10"
                            value={formData.confidenceBefore}
                            onChange={handleChange}
                            className="w-full accent-blue-500"
                        />
                    </div>
                    <div className="space-y-2">
                        <div className="flex justify-between text-xs text-zinc-400">
                            <span>Confidence AFTER (1-10)</span>
                            <span className="text-white font-bold">{formData.confidenceAfter}</span>
                        </div>
                        <input
                            type="range"
                            name="confidenceAfter"
                            min="1"
                            max="10"
                            value={formData.confidenceAfter}
                            onChange={handleChange}
                            className="w-full accent-purple-500"
                        />
                    </div>
                </div>

                {/* Result Preview */}
                <div className="bg-zinc-900 rounded-lg p-4 flex flex-col items-center justify-center border border-zinc-800">
                    <div className="text-xs text-zinc-400 mb-1">SCORE PERCENTAGE</div>
                    <div className={`text-3xl font-bold ${percentage >= 80 ? 'text-green-400' : percentage >= 50 ? 'text-yellow-400' : 'text-red-400'}`}>
                        {percentage}%
                    </div>
                    <div className="text-[10px] text-zinc-500 mt-2">
                        {percentage >= 80 ? 'Excellent!' : percentage >= 50 ? 'Keep Pushing!' : 'Needs Improvement'}
                    </div>
                </div>
            </div>

            <div className="mt-6 flex justify-end">
                <button
                    type="submit"
                    className="px-6 py-2 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white font-bold rounded-lg transition-all flex items-center gap-2"
                >
                    <Save size={18} /> Save Mock Test
                </button>
            </div>
        </form>
    );
};

// ============================================
// HISTORY ITEM
// ============================================
const MockTestItem = ({ test, onDelete }) => {
    return (
        <tr className="hover:bg-zinc-800/30 transition-colors group">
            <td className="px-4 py-3 text-sm text-zinc-400">{test.date}</td>
            <td className="px-4 py-3">
                {test.revised === 'yes'
                    ? <span className="inline-flex items-center gap-1 text-xs text-green-400 bg-green-500/10 px-2 py-0.5 rounded"><CheckCircle size={12} /> Yes</span>
                    : <span className="inline-flex items-center gap-1 text-xs text-red-400 bg-red-500/10 px-2 py-0.5 rounded"><XCircle size={12} /> No</span>
                }
            </td>
            <td className="px-4 py-3 text-sm">
                <div className="flex items-center gap-2">
                    <span className="text-zinc-500" title="Before">B:{test.confidenceBefore}</span>
                    <span className="text-zinc-600">→</span>
                    <span className={test.confidenceAfter > test.confidenceBefore ? 'text-green-400' : 'text-zinc-300'} title="After">
                        A:{test.confidenceAfter}
                    </span>
                </div>
            </td>
            <td className="px-4 py-3 text-sm">
                <div className="flex flex-col">
                    <span className="text-white">{test.percentage}%</span>
                    <span className="text-[10px] text-zinc-500">{test.correctQuestions}/{test.totalQuestions}</span>
                </div>
            </td>
            <td className="px-4 py-3 text-right">
                <button
                    onClick={() => onDelete(test.id)}
                    className="p-1.5 text-zinc-600 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                >
                    <Trash2 size={14} />
                </button>
            </td>
        </tr>
    );
};

// ============================================
// MAIN COMPONENT
// ============================================
const MockTestTracker = () => {
    const [mockTests, setMockTests] = useState([]);
    const [isFormOpen, setIsFormOpen] = useState(false);

    useEffect(() => {
        setMockTests(getMockTests().sort((a, b) => b.timestamp - a.timestamp));
    }, []);

    const refreshData = () => {
        setMockTests(getMockTests().sort((a, b) => b.timestamp - a.timestamp));
    };

    const handleSave = (data) => {
        addMockTest(data);
        setIsFormOpen(false);
        refreshData();
    };

    const handleDelete = (id) => {
        if (confirm('Are you sure you want to delete this test?')) {
            deleteMockTest(id);
            refreshData();
        }
    };

    return (
        <div className="bg-surface border border-zinc-800 rounded-xl p-6">
            <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-purple-500/10 rounded-lg">
                        <TrendingUp className="text-purple-500" size={24} />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent">
                            Mock-Test Analysis
                        </h2>
                        <p className="text-xs text-zinc-500">Track your confidence and scores</p>
                    </div>
                </div>

                {!isFormOpen && (
                    <button
                        onClick={() => setIsFormOpen(true)}
                        className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-semibold rounded-lg transition-colors flex items-center gap-2"
                    >
                        <Plus size={16} /> Record a Mock-Test
                    </button>
                )}
            </div>

            {isFormOpen && (
                <MockTestForm onSubmit={handleSave} onCancel={() => setIsFormOpen(false)} />
            )}

            {mockTests.length > 0 ? (
                <div className="overflow-hidden rounded-lg border border-zinc-800">
                    <table className="w-full">
                        <thead className="bg-zinc-900 border-b border-zinc-800">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase">Date</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase">Revised</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase">Confidence</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-zinc-400 uppercase">Score</th>
                                <th className="px-4 py-3 text-right text-xs font-semibold text-zinc-400 uppercase">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800">
                            {mockTests.map(test => (
                                <MockTestItem key={test.id} test={test} onDelete={handleDelete} />
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                !isFormOpen && (
                    <div className="text-center py-12 text-zinc-500 border-2 border-dashed border-zinc-800 rounded-lg bg-zinc-900/30">
                        <AlertCircle size={32} className="mx-auto mb-3 opacity-20" />
                        <p>No mock tests recorded yet.</p>
                        <p className="text-xs mt-1">Take a test and record your progress!</p>
                    </div>
                )
            )}
        </div>
    );
};

export default MockTestTracker;
