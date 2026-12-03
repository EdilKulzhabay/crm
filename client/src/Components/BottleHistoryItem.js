import moment from "moment-timezone";
import Div from "./Div";
import Li from "./Li";
import Info from "./Info";
import MyButton from "./MyButton";
import BottleOperationLabel, { formatBottleCount } from "./BottleOperationLabel";

/**
 * Одна операция с бутылями франчайзи (DepartmentHistory).
 * @param {{ item: object, onDelete?: (id: string) => void }} props — без onDelete кнопки «Удалить» нет
 */
export default function BottleHistoryItem({ item, onDelete }) {
    const { operation, data = {} } = item || {};

    return (
        <div>
            <Div>
                <BottleOperationLabel item={item} />
                {onDelete && <MyButton click={() => onDelete(item._id)}>Удалить</MyButton>}
            </Div>
            <Li>
                Франчайзи: {item?.franchisee?.fullName}
                {data.b12kol !== 0 && <span> 12,5: <Info>{formatBottleCount(operation, data.b12kol)}</Info></span>}
                {data.b19kol !== 0 && <span> 18,9: <Info>{formatBottleCount(operation, data.b19kol)}</Info></span>}
            </Li>
            {item?.limitAfter && (
                <Li>
                    Доступно после: 12,5 <Info>{item.limitAfter.b12kol}</Info> 18,9 <Info>{item.limitAfter.b19kol}</Info>
                </Li>
            )}
            <Li>
                Дата и время: {moment(item?.createdAt).tz("Asia/Almaty").format("YYYY-MM-DD HH:mm")}
            </Li>
        </div>
    );
}
