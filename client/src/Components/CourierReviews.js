import { useCallback, useEffect, useRef, useState } from "react";
import api from "../api";
import Div from "./Div";
import Li from "./Li";
import LinkButton from "./LinkButton";
import MyButton from "./MyButton";

const JSON_HEADERS = { headers: { "Content-Type": "application/json" } };

const formatDay = (day) => (day ? day.split("-").reverse().join(".") : "без даты");
const clientLabel = ({ name, phone }) => [name || "Без имени", phone].filter(Boolean).join(", ");

/** Страница курьера (суперадмин): кто и за какой заказ поставил оценку, новые сверху */
export default function CourierReviews({ courierId }) {
    const [reviews, setReviews] = useState([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const lastRequest = useRef(0);

    const load = useCallback(async (nextPage) => {
        const request = ++lastRequest.current;
        setIsLoading(true);
        setError("");
        try {
            const { data } = await api.post("/getCourierReviewsAdmin", { courierId, page: nextPage }, JSON_HEADERS);
            if (request !== lastRequest.current) return;
            setReviews((prev) => (nextPage === 1 ? data.reviews : [...prev, ...data.reviews]));
            setHasMore(data.hasMore);
            setPage(nextPage);
        } catch (e) {
            if (request !== lastRequest.current) return;
            setError(e.response?.data?.message || "Не удалось загрузить оценки");
        } finally {
            if (request === lastRequest.current) setIsLoading(false);
        }
    }, [courierId]);

    useEffect(() => {
        setReviews([]);
        setHasMore(false);
        load(1);
    }, [load]);

    return (
        <>
            <Div />
            <Div className="text-xl font-bold">Оценки клиентов</Div>
            {reviews.length > 0 && (
                <div className="max-h-[600px] overflow-y-auto">
                    {reviews.map((review) => (
                        <Li key={review.orderId}>
                            <div className="flex items-center gap-x-2 flex-wrap">
                                <div className="text-yellow-400">⭐ {review.rating}</div>
                                <div>{formatDay(review.date)}</div>
                                <div>|</div>
                                {review.client
                                    ? <LinkButton href={`/ClientPage/${review.client.id}`}>{clientLabel(review.client)}</LinkButton>
                                    : <div>Клиент удалён</div>}
                                {review.address && <div>{review.address}</div>}
                                <LinkButton color="green" href={`/OrderPage/${review.orderId}`}>Заказ</LinkButton>
                                {review.comment && <div className="text-yellow-300">«{review.comment}»</div>}
                                {review.isAuto && <div>(вероятно, поставлена автоматически при смене пароля в CRM)</div>}
                            </div>
                        </Li>
                    ))}
                </div>
            )}
            {!isLoading && !error && reviews.length === 0 && <Li>Оценок пока нет</Li>}
            {isLoading && <Li>Загрузка...</Li>}
            {error && (
                <Li>
                    <span className="text-red">{error}</span>{" "}
                    <MyButton click={() => load(reviews.length > 0 ? page + 1 : 1)}>Повторить</MyButton>
                </Li>
            )}
            {hasMore && !isLoading && !error && <Li><MyButton click={() => load(page + 1)}>Показать ещё</MyButton></Li>}
        </>
    );
}
