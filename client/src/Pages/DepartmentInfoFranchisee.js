import { useEffect, useState } from "react";
import BottleHistoryItem from "../Components/BottleHistoryItem";
import Container from "../Components/Container";
import Div from "../Components/Div";
import DataInput from "../Components/DataInput";
import MyButton from "../Components/MyButton";
import useFetchUserData from "../customHooks/useFetchUserData";
import api from "../api";
import Li from "../Components/Li";
import { useParams } from "react-router-dom";
import Info from "../Components/Info";
import MySnackBar from "../Components/MySnackBar";

const getCurrentDate = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export default function DepartmentInfoFranchisee() {
    const userData = useFetchUserData()
    const {id} = useParams()

    const [info, setInfo] = useState(null)
    const [history, setHistory] = useState(null)
    const [date, setDate] = useState(getCurrentDate());

    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState("");
    const [status, setStatus] = useState("");

    const closeSnack = () => {
        setOpen(false);
    };

    const handleDateChange = (e) => {
        let input = e.target.value.replace(/\D/g, ""); // Remove all non-digit characters
        if (input.length > 8) input = input.substring(0, 8); // Limit input to 8 digits

        const year = input.substring(0, 4);
        const month = input.substring(4, 6);
        const day = input.substring(6, 8);

        let formattedValue = year;
        if (input.length >= 5) {
            formattedValue += "-" + month;
        }
        if (input.length >= 7) {
            formattedValue += "-" + day;
        }

        setDate(formattedValue);
    };

    const getDepartmentInfoFranchisee = () => {
        if (date.length !== 10) {
            setOpen(true)
            setStatus("error")
            setMessage("Введите даты в формате ГГГГ-ММ-ДД")
            return
        }
        api.post("/getDepartmentInfoFranchisee", {id, date}, {
            headers: { "Content-Type": "application/json" },
        }).then(({data}) => {
            setInfo(data.info)
            setHistory(data.history)
        }).catch((e) => {
            console.log(e);
        })
    }

    useEffect(() => {
        getDepartmentInfoFranchisee()
    }, [])

    const deleteDepartmentHistory = (id) => {
        api.post("/deleteDepartmentHistory", {id}, {
            headers: { "Content-Type": "application/json" },
        }).then(({data}) => {
            if (data.success) {
                getDepartmentInfoFranchisee()
            }
        }).catch((e) => {
            console.log(e);
        })
    }

    return <Container role={userData?.role}>
        <Div>Сводные данные цеха</Div>
        <Div />
        <Div>Фильтры:</Div>
        <>
            <Li>
                <div className="flex items-center gap-x-3 flex-wrap">
                    <div>Дата:</div>
                    <div className="text-red">
                        [
                        <DataInput
                            color="red"
                            value={date}
                            change={handleDateChange}
                        />
                        ]
                    </div>
                    <MyButton click={getDepartmentInfoFranchisee}>
                        <span className="text-green-400">
                            Применить
                        </span>
                    </MyButton>
                </div>
            </Li>
        </>
        <Div />
        <Div>Франчайзи {info?.fullName}:</Div>
        <Li>Отпущено 12,5: <Info>{info?.totalGivenB12}</Info></Li>
        <Li>Отпущено 18,9: <Info>{info?.totalGivenB19}</Info></Li>
        <Li>Принято 12,5: <Info>{info?.totalReceivedB12}</Info></Li>
        <Li>Принято 18,9: <Info>{info?.totalReceivedB19}</Info></Li>
        <Li>Брак 12,5: <Info>{info?.totalDefectB12 || 0}</Info></Li>
        <Li>Брак 18,9: <Info>{info?.totalDefectB19 || 0}</Info></Li>
        <Li>Корректировки 12,5: <Info>{info?.totalAdjustmentB12 || 0}</Info></Li>
        <Li>Корректировки 18,9: <Info>{info?.totalAdjustmentB19 || 0}</Info></Li>
        <Li>Возмещено 12,5: <Info>{info?.totalCompensationB12 || 0}</Info></Li>
        <Li>Возмещено 18,9: <Info>{info?.totalCompensationB19 || 0}</Info></Li>
        <Div />

        {history && history.length > 0 && history.map((item) => {
            return <BottleHistoryItem key={item?._id} item={item} onDelete={deleteDepartmentHistory} />
        })}
        <MySnackBar
            open={open}
            text={message}
            status={status}
            close={closeSnack}
        />
        <Div />
    </Container>
}