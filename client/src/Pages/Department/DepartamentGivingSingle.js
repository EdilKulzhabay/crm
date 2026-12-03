import { useEffect, useState } from "react";
import Container from "../../Components/Container";
import useFetchUserData from "../../customHooks/useFetchUserData";
import api from "../../api";
import MyButton from "../../Components/MyButton";
import Div from "../../Components/Div";
import MySnackBar from "../../Components/MySnackBar";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import DepartmentBottleInputs, { EMPTY_BOTTLE_COUNTS, hasBottles, toBottlePayload } from "../../Components/DepartmentBottleInputs";

export default function DepartamentGivingSingle() {
    const userData = useFetchUserData();
    const navigate = useNavigate()
    const [franchisees, setFranchisees] = useState([]);
    const [chFranchisee, setChFranchisee] = useState(null);
    const [counts, setCounts] = useState(EMPTY_BOTTLE_COUNTS);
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

    const give = () => {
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
                navigate(-1)
            }
        }).catch((e) => {
            showSnack("error", e.response?.data?.message || "Не удалось отпустить бутыли");
        }).finally(() => setIsSending(false))
    }

    return (
        <Container role={userData?.role}>
            <Div>
                Отпустить бутыли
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
                                <div className={clsx("", {"bg-red": item.status === "inActive"})}>{item.fullName}</div>
                                {item.status === "active" && <MyButton click={() => {setChFranchisee(item)}}>Выбрать</MyButton>}

                            </Div>
                        </div>
                    );
                })}
            </> : <>
                <Div>{chFranchisee.fullName} <MyButton click={() => {setChFranchisee(null)}}>Отменить</MyButton></Div>
            </>}

            {chFranchisee !== null && <>
                <DepartmentBottleInputs
                    counts={counts}
                    onChange={setCounts}
                    limits={{ b12kol: chFranchisee.b12kol, b19kol: chFranchisee.b19kol }}
                />
                <Div />
                <Div>
                    <MyButton click={give}>Завершить</MyButton>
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
