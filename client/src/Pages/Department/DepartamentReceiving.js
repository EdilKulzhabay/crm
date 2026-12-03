import { useEffect, useState } from "react";
import Container from "../../Components/Container";
import useFetchUserData from "../../customHooks/useFetchUserData";
import api from "../../api";
import MyButton from "../../Components/MyButton";
import Div from "../../Components/Div";
import MySnackBar from "../../Components/MySnackBar";
import DepartmentBottleInputs, { EMPTY_BOTTLE_COUNTS, hasBottles, toBottlePayload } from "../../Components/DepartmentBottleInputs";

export default function DepartamentReceiving() {
    const userData = useFetchUserData();
    const [franchisees, setFranchisees] = useState([]);
    const [chFranchisee, setChFranchisee] = useState(null);
    const [counts, setCounts] = useState(EMPTY_BOTTLE_COUNTS);
    const [defectCounts, setDefectCounts] = useState(EMPTY_BOTTLE_COUNTS);
    const [isSending, setIsSending] = useState(false);

    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState("");
    const [status, setStatus] = useState("");

    const closeSnack = () => {
        setOpen(false);
    };

    const showSnack = (snackStatus, text) => {
        setOpen(true);
        setStatus(snackStatus);
        setMessage(text);
    };

    useEffect(() => {
        api.get("/getAllFranchisee", {
            headers: {"Content-Type": "application/json"}
        }).then(({ data }) => {
            setFranchisees(data.franchisees);
        }).catch((e) => {
            console.log(e);
        });
    }, []);

    const receive = () => {
        if (isSending) return;
        if (!hasBottles(counts)) {
            showSnack("error", "Необходимо ввести количество бутылей");
            return;
        }
        setIsSending(true);
        api.post("/departmentAction", {franchisee: chFranchisee._id, data: toBottlePayload(counts)}, {
            headers: {"Content-Type": "application/json"}
        }).then(({data}) => {
            if (data.success) {
                showSnack("success", "Все прошло успешно");
                setCounts(EMPTY_BOTTLE_COUNTS)
                setChFranchisee(null)
            }
        }).catch((e) => {
            showSnack("error", e.response?.data?.message || "Не удалось принять бутыли");
        }).finally(() => setIsSending(false))
    }

    // Брак: франчайзи сдаёт бракованные бутыли — списываются с лимита и учитываются отдельно
    const recordDefect = () => {
        if (isSending) return;
        if (!hasBottles(defectCounts)) {
            showSnack("error", "Необходимо ввести количество бракованных бутылей");
            return;
        }
        setIsSending(true);
        api.post("/departmentDefect", {franchisee: chFranchisee._id, data: toBottlePayload(defectCounts)}, {
            headers: {"Content-Type": "application/json"}
        }).then(({data}) => {
            if (data.success) {
                showSnack("success", "Брак записан");
                setDefectCounts(EMPTY_BOTTLE_COUNTS)
            }
        }).catch((e) => {
            showSnack("error", e.response?.data?.message || "Не удалось записать брак");
        }).finally(() => setIsSending(false))
    }

    return (
        <Container role={userData?.role}>
            <Div>
                Принять бутыли
            </Div>
            <Div />
            {chFranchisee === null ? <>
                <Div>
                    Список франчайзи
                </Div>
                {franchisees.map((item) => {
                    return (
                        <div key={item._id}>
                            <Div>
                                {item.fullName}
                                <MyButton click={() => {setChFranchisee(item)}}>Выбрать</MyButton>
                            </Div>
                            <Div />
                        </div>
                    );
                })}
            </> : <>
                <Div>{chFranchisee.fullName} <MyButton click={() => {setChFranchisee(null)}}>Отменить</MyButton></Div>
            </>}

            {chFranchisee !== null && <>
                <DepartmentBottleInputs counts={counts} onChange={setCounts} />
                <Div />
                <Div>
                    <MyButton click={receive}>Принять</MyButton>
                    <MyButton click={receive}>Завершить</MyButton>
                </Div>
                <Div />
                <Div>Брак</Div>
                <DepartmentBottleInputs counts={defectCounts} onChange={setDefectCounts} />
                <Div />
                <Div>
                    <MyButton click={recordDefect}>Записать брак</MyButton>
                </Div>
            </>}
            <Div />
            <MySnackBar
                open={open}
                text={message}
                status={status}
                close={closeSnack}
            />
        </Container>
    );
}
