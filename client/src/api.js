import axios from "axios";

const api = axios.create({
    baseURL: process.env.REACT_APP_PORT,
    timeout: 1000 * 30,
    headers: {
        "X-Requested-With": "XMLHttpRequest",
    },
});

api.interceptors.request.use((config) => {
    config.headers.Authorization = window.localStorage.getItem("token");
    return config;
});

api.interceptors.response.use(
    (response) => response,
    (error) => {
        const isAquaMarket = localStorage.getItem("aquaMarketData") !== null;
        // /getMe не знает аквамаркеты и всегда отвечает им 403 — это не повод выходить из кабинета
        const isExpectedDenial = isAquaMarket && error.config?.url === "/getMe";
        if (error.response?.status === 403 && !isExpectedDenial) {
            localStorage.removeItem("token");
            // Кабинет аквамаркета входит на своей странице; без очистки aquaMarketData она вернула бы обратно по кругу
            localStorage.removeItem("aquaMarketData");
            window.location.href = isAquaMarket ? "/aquaMarketLogin" : "/login";
        }
        return Promise.reject(error);
    }
);

export default api;