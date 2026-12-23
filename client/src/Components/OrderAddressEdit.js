import { useState } from "react";
import api from "../api";
import Li from "./Li";
import Li2 from "./Li2";
import MyButton from "./MyButton";
import MyInput from "./MyInput";
import { generate2GisLink, orderAddressToForm } from "../utils/orderAddress";

/** Доставленный/отменённый заказ не меняется (то же — FINISHED_ORDER_STATUSES на сервере) */
const FINISHED_ORDER_STATUSES = ["delivered", "cancelled"];

const TEXT_FIELDS = [
    { name: "name", label: "Название" },
    { name: "street", label: "Улица" },
    { name: "house", label: "Дом" },
    { name: "apartment", label: "Квартира/офис" },
    { name: "link", label: "Ссылка 2ГИС" },
    { name: "lat", label: "Широта" },
    { name: "lon", label: "Долгота" },
];
/** При смене улицы или дома прежние ссылка и координаты ведут на старое место */
const LOCATION_FIELDS = ["street", "house"];

/**
 * Страница заказа: изменить адрес этого заказа. Сервер сам обновляет адрес
 * и у курьера-агрегатора, если заказ уже у него. Карточка клиента не меняется.
 * @param {{ order: object, onChanged: (message: string) => void, onError: (message: string) => void }} props
 */
export default function OrderAddressEdit({ order, onChanged, onError }) {
    const [form, setForm] = useState(null);
    const [isLinkEdited, setIsLinkEdited] = useState(false);
    const [isPointEdited, setIsPointEdited] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    if (FINISHED_ORDER_STATUSES.includes(order?.status)) return null;

    const toggleForm = () => {
        setForm(form ? null : orderAddressToForm(order));
        setIsLinkEdited(false);
        setIsPointEdited(false);
    };

    const handleChange = (event) => {
        const { name, value } = event.target;
        const next = { ...form, [name]: value };
        if (name === "link") setIsLinkEdited(true);
        if (name === "lat" || name === "lon") setIsPointEdited(true);
        if (LOCATION_FIELDS.includes(name)) {
            // Введённое оператором вручную не затираем
            if (!isLinkEdited) next.link = generate2GisLink(`${next.street} ${next.house}`.trim());
            if (!isPointEdited) Object.assign(next, { lat: "", lon: "" });
        }
        setForm(next);
    };

    const save = () => {
        if (isSaving) return;
        const { lat, lon, ...fields } = form;
        setIsSaving(true);
        api.post("/updateOrderAddress", { orderId: order._id, address: { ...fields, point: { lat, lon } } })
            .then(({ data }) => {
                setForm(null);
                onChanged(data.message);
            })
            .catch((e) => onError(e?.response?.data?.message || "Не удалось изменить адрес"))
            .finally(() => setIsSaving(false));
    };

    return (
        <>
            <Li>
                <div className="flex items-center gap-x-3 flex-wrap">
                    <MyButton click={toggleForm}>{form ? "Отмена" : "Изменить адрес"}</MyButton>
                    {form && order?.courierAggregator && (
                        <div className="text-yellow-300">Заказ у курьера — адрес изменится и у него</div>
                    )}
                </div>
            </Li>
            {form && <>
                {TEXT_FIELDS.map(({ name, label }) => (
                    <Li2 key={name}>
                        <div className="flex items-center gap-x-3 flex-wrap">
                            <div>{label}:</div>
                            <MyInput name={name} value={form[name]} change={handleChange} color="white" />
                        </div>
                    </Li2>
                ))}
                {(form.lat === "" || form.lon === "") && (
                    <Li2>
                        <div className="text-yellow-300">Нет координат — курьер не увидит точку на карте</div>
                    </Li2>
                )}
                <Li2>
                    <MyButton click={save}>
                        <span className="text-green-400">{isSaving ? "Сохранение..." : "Сохранить"}</span>
                    </MyButton>
                </Li2>
            </>}
        </>
    );
}
