module.exports = [
    { id: 'db:init', label: 'Initializing local vault...', weight: 15 },
    { id: 'cache:init', label: 'Warming up resource caches...', weight: 15 },
    { id: 'network:check', label: 'Checking network status...', weight: 10 },
    { id: 'modules:load', label: 'Loading background routines...', weight: 20 },
    { id: 'window:create', label: 'Creating application workspace...', weight: 20 },
    { id: 'window:ready', label: 'Preparing user interface...', weight: 20 },
];
